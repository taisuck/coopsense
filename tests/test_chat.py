import asyncio
import json
import re
import ssl
import time
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from types import SimpleNamespace
from typing import ClassVar

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.security import create_access_token
from app.main import app
from app.routers.chat import broker
from app.routers.chat.broker import BrokerError, DynSecAdmin, dynsec
from app.routers.chat.repository import MqttClientRepository
from app.routers.chat.service import MqttCredentialService
from app.routers.chat.worker import chat_worker

MESSAGES = "/api/v1/chat/messages"
CREDENTIALS = "/api/v1/chat/mqtt-credentials"
MESSAGE_KEYS = {
    "id",
    "question",
    "answer",
    "sources",
    "status",
    "error_code",
    "created_at",
    "started_at",
    "completed_at",
}


def add_user(db, status="active"):
    now = datetime.now(UTC)
    user_id = ObjectId()
    db.users.insert_one(
        {
            "_id": user_id,
            "email": None,
            "email_verified": False,
            "name": None,
            "role": "user",
            "status": status,
            "schema_version": 1,
            "created_at": now,
            "updated_at": now,
        }
    )
    return user_id


def session_cookie(user_id):
    return {"cookie": f"access_token={create_access_token(str(user_id))}"}


def add_message(db, user_id, status="completed", **fields):
    """처리 대기열에 넣지 않고 DB에만 메시지를 만든다."""
    now = datetime.now(UTC)
    pending = status in ("queued", "processing")
    doc = {
        "_id": ObjectId(),
        "user_id": user_id,
        "question": "질문",
        "answer": "답변" if status == "completed" else None,
        "sources": [],
        "status": status,
        "pending": pending,
        "error_code": None,
        "created_at": now,
        "started_at": now if status != "queued" else None,
        "completed_at": None if pending else now,
        "schema_version": 1,
        **fields,
    }
    db.chat_messages.insert_one(doc)
    return doc["_id"]


def wait_for(db, message_id, statuses=("completed", "failed"), timeout=5.0):
    """백그라운드 워커가 메시지를 끝낼 때까지 기다린다."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        doc = db.chat_messages.find_one({"_id": ObjectId(message_id)})
        if doc is not None and doc["status"] in statuses:
            return doc
        time.sleep(0.02)
    raise AssertionError(f"메시지가 끝나지 않음: {doc}")


def published_for(mqtt, message_id):
    """그 메시지의 알림 (topic, payload) 목록"""
    return [
        (topic, payload)
        for topic, payload in list(mqtt.published)
        if payload["message"]["id"] == str(message_id)
    ]


def events(mqtt, message_id):
    return [
        payload["message"]["status"] for _, payload in published_for(mqtt, message_id)
    ]


def wait_for_events(mqtt, message_id, expected, timeout=5.0):
    """워커는 DB에 저장한 뒤 알림을 보내므로, DB 상태만 보고 바로 알림을 확인하면 틈이 생긴다.

    기대한 개수만큼 알림이 올 때까지 기다린 뒤 상태 목록을 확인하고, 마지막 알림을 돌려준다.
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if len(events(mqtt, message_id)) >= len(expected):
            break
        time.sleep(0.01)
    assert events(mqtt, message_id) == expected
    return published_for(mqtt, message_id)[-1]


@pytest.fixture
def user(client, db):
    user_id = add_user(db)
    client.headers.update(session_cookie(user_id))
    return user_id


@pytest.fixture
def chain(monkeypatch):
    """가짜 RAG 체인. delay초 기다리고, error가 있으면 그 예외를 낸다."""
    state = SimpleNamespace(calls=[], delay=0.0, error=None, running=0, max_running=0)

    async def ainvoke(question):
        state.calls.append(question)
        state.running += 1
        state.max_running = max(state.max_running, state.running)
        try:
            if state.delay:
                await asyncio.sleep(state.delay)
        finally:
            state.running -= 1
        if state.error is not None:
            raise state.error
        docs = [SimpleNamespace(metadata={"page": page}) for page in (6, 2, 6)]
        return {"context": docs, "question": question, "answer": "안녕하세요"}

    monkeypatch.setattr(
        "app.routers.chat.worker.rag_chain", SimpleNamespace(ainvoke=ainvoke)
    )
    return state


# ---- 질문 접수 ----


def test_create_accepts_and_processes(client, db, user, chain, mqtt):
    """202로 접수하고, 워커가 답변과 페이지 번호를 저장하며 상태마다 알린다."""
    response = client.post(MESSAGES, json={"question": "  연차는?\n "})
    assert response.status_code == 202
    body = response.json()
    assert set(body) == MESSAGE_KEYS
    assert body["question"] == "연차는?"
    assert body["status"] == "queued"
    assert body["answer"] is None and body["sources"] == []
    assert body["error_code"] is None
    assert body["started_at"] is None and body["completed_at"] is None

    doc = wait_for(db, body["id"])
    assert doc["status"] == "completed"
    assert doc["question"] == "연차는?"
    assert doc["answer"] == "안녕하세요"
    assert doc["sources"] == [3, 7]
    assert doc["pending"] is False
    assert doc["started_at"] is not None and doc["completed_at"] is not None
    assert chain.calls == ["연차는?"]

    topic, payload = wait_for_events(
        mqtt, body["id"], ["queued", "processing", "completed"]
    )
    assert topic == f"coopsense/users/{user}/chat"
    assert payload["type"] == "chat.message.updated"
    assert set(payload["message"]) == MESSAGE_KEYS
    assert payload["message"]["sources"] == [3, 7]
    # 접수 응답과 MQTT 알림의 시각 형식이 같다.
    assert payload["message"]["created_at"] == body["created_at"]


@pytest.mark.parametrize(
    "question",
    ["", "   \n\t ", "가" * 2001, " " + "가" * 2001, None, 123],
    ids=["empty", "blank", "too-long", "too-long-with-space", "null", "number"],
)
def test_invalid_question(client, db, user, question):
    response = client.post(MESSAGES, json={"question": question})
    assert response.status_code == 422
    assert db.chat_messages.count_documents({}) == 0


def test_question_is_required(client, db, user):
    assert client.post(MESSAGES, json={}).status_code == 422


def test_max_length_after_strip(client, db, user, chain):
    """앞뒤 공백을 뺀 길이로 센다. 이모지도 한 글자(코드 포인트)다."""
    question = "😀" * 2000
    response = client.post(MESSAGES, json={"question": f"  {question}  "})
    assert response.status_code == 202
    assert response.json()["question"] == question


def test_pending_question_conflicts(client, db, user, mqtt):
    add_message(db, user, status="processing")
    response = client.post(MESSAGES, json={"question": "질문"})
    assert response.status_code == 409
    assert db.chat_messages.count_documents({}) == 1
    assert mqtt.published == []


def test_other_users_pending_does_not_conflict(client, db, user, chain):
    add_message(db, add_user(db), status="queued")
    add_message(db, user, status="completed")
    assert client.post(MESSAGES, json={"question": "질문"}).status_code == 202


def test_queue_full(client, db, user, monkeypatch, mqtt):
    monkeypatch.setattr(settings, "chat_queue_limit", 3)
    for _ in range(3):
        add_message(db, add_user(db), status="queued")
    response = client.post(MESSAGES, json={"question": "질문"})
    assert response.status_code == 503
    assert "retry-after" not in response.headers
    assert db.chat_messages.count_documents({}) == 3
    assert mqtt.published == []


def test_conflict_is_checked_before_queue_full(client, db, user, monkeypatch):
    monkeypatch.setattr(settings, "chat_queue_limit", 1)
    add_message(db, user, status="queued")
    assert client.post(MESSAGES, json={"question": "질문"}).status_code == 409


@pytest.mark.parametrize(
    "headers",
    [{}, {"cookie": "access_token=not-a-token"}],
    ids=["no-session", "bad-token"],
)
def test_create_requires_session(client, db, chain, headers):
    """인증을 본문 검사보다 먼저 한다."""
    for body in ({"question": "질문"}, {"question": ""}):
        response = client.post(MESSAGES, json=body, headers=headers)
        assert response.status_code == 401
    assert db.chat_messages.count_documents({}) == 0
    assert chain.calls == []


def test_disabled_user_is_rejected(client, db, chain):
    headers = session_cookie(add_user(db, status="disabled"))
    response = client.post(MESSAGES, json={"question": "질문"}, headers=headers)
    assert response.status_code == 401
    assert client.get(MESSAGES, headers=headers).status_code == 401
    assert client.post(CREDENTIALS, headers=headers).status_code == 401


# ---- 백그라운드 처리 ----


def test_llm_timeout(client, db, user, chain, monkeypatch, mqtt):
    monkeypatch.setattr(settings, "llm_timeout_seconds", 0.1)
    chain.delay = 5
    message_id = client.post(MESSAGES, json={"question": "질문"}).json()["id"]
    doc = wait_for(db, message_id)
    assert doc["status"] == "failed"
    assert doc["error_code"] == "llm_timeout"
    assert doc["answer"] is None and doc["sources"] == []
    assert doc["pending"] is False and doc["completed_at"] is not None
    _, payload = wait_for_events(mqtt, message_id, ["queued", "processing", "failed"])
    assert payload["message"]["error_code"] == "llm_timeout"


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (ConnectionError("ollama down"), "llm_unavailable"),
        (ValueError("bug"), "internal_error"),
    ],
)
def test_llm_error(client, db, user, chain, mqtt, error, code):
    chain.error = error
    message_id = client.post(MESSAGES, json={"question": "질문"}).json()["id"]
    doc = wait_for(db, message_id)
    assert doc["status"] == "failed"
    assert doc["error_code"] == code
    _, payload = wait_for_events(mqtt, message_id, ["queued", "processing", "failed"])
    assert payload["message"]["error_code"] == code
    # 끝나면 다시 질문할 수 있다.
    chain.error = None
    assert client.post(MESSAGES, json={"question": "다시"}).status_code == 202


def test_startup_recovery(db, chain, mqtt):
    """시작 시 processing은 server_restarted로 실패시키고, queued는 접수 순서대로 처리한다."""
    old = datetime.now(UTC) - timedelta(minutes=5)
    stuck = add_message(db, add_user(db), status="processing")
    second = add_message(
        db, add_user(db), status="queued", question="두번째", created_at=old
    )
    first = add_message(
        db,
        add_user(db),
        status="queued",
        question="첫번째",
        created_at=old - timedelta(minutes=1),
    )

    with TestClient(app, base_url="https://testserver"):
        failed = wait_for(db, stuck)
        assert failed["status"] == "failed"
        assert failed["error_code"] == "server_restarted"
        assert failed["pending"] is False
        assert wait_for(db, first)["status"] == "completed"
        assert wait_for(db, second)["status"] == "completed"
        # 워커가 멈추기 전에 알림까지 확인한다.
        wait_for_events(mqtt, stuck, ["failed"])
        wait_for_events(mqtt, first, ["processing", "completed"])
        wait_for_events(mqtt, second, ["processing", "completed"])

    assert chain.calls == ["첫번째", "두번째"]


def test_one_at_a_time(client, db, chain, mqtt):
    """동시 처리 수 1이면 여러 사용자의 질문도 접수 순서대로 하나씩 처리한다."""
    chain.delay = 0.1
    ids = []
    for i in range(3):
        headers = session_cookie(add_user(db))
        response = client.post(MESSAGES, json={"question": f"q{i}"}, headers=headers)
        assert response.status_code == 202
        ids.append(response.json()["id"])
    docs = [wait_for(db, message_id) for message_id in ids]
    assert [d["status"] for d in docs] == ["completed"] * 3
    assert chain.max_running == 1
    assert chain.calls == ["q0", "q1", "q2"]
    # 앞 질문이 끝난 뒤에 다음 질문을 시작한다.
    for prev, nxt in pairwise(docs):
        assert prev["completed_at"] <= nxt["started_at"]


def test_claim_failure_does_not_leave_pending(
    client, db, user, chain, mqtt, monkeypatch
):
    """가져가기(queued→processing) 자체가 실패해도 미완료로 남지 않고 internal_error가 된다."""

    real_claim = chat_worker.messages.claim
    calls = []

    async def broken_claim(message_id):
        # 첫 번째만 실패시킨다.
        calls.append(message_id)
        if len(calls) == 1:
            raise RuntimeError("db down")
        return await real_claim(message_id)

    monkeypatch.setattr(chat_worker.messages, "claim", broken_claim)
    message_id = client.post(MESSAGES, json={"question": "질문"}).json()["id"]
    doc = wait_for(db, message_id)
    assert doc["status"] == "failed"
    assert doc["error_code"] == "internal_error"
    assert doc["pending"] is False
    assert chain.calls == []
    wait_for_events(mqtt, message_id, ["queued", "failed"])
    again = client.post(MESSAGES, json={"question": "다시"})
    assert again.status_code == 202
    assert wait_for(db, again.json()["id"])["status"] == "completed"


# ---- 히스토리 ----


def test_history_pages(client, db, user):
    ids = [add_message(db, user, question=f"q{i}") for i in range(5)]
    add_message(db, add_user(db), question="남의 질문")

    page = client.get(MESSAGES, params={"limit": 2}).json()
    assert [m["question"] for m in page["items"]] == ["q4", "q3"]
    assert page["has_more"] is True
    assert page["next_before"] == str(ids[3])
    assert set(page["items"][0]) == MESSAGE_KEYS

    page = client.get(MESSAGES, params={"limit": 2, "before": page["next_before"]})
    page = page.json()
    assert [m["question"] for m in page["items"]] == ["q2", "q1"]
    assert page["has_more"] is True

    page = client.get(MESSAGES, params={"limit": 2, "before": page["next_before"]})
    page = page.json()
    assert [m["question"] for m in page["items"]] == ["q0"]
    assert page == {**page, "has_more": False, "next_before": None}


def test_history_default_and_exact_limit(client, db, user):
    for i in range(3):
        add_message(db, user, question=f"q{i}")
    page = client.get(MESSAGES).json()
    assert len(page["items"]) == 3 and page["has_more"] is False
    page = client.get(MESSAGES, params={"limit": 3}).json()
    assert page["has_more"] is False and page["next_before"] is None


def test_history_hides_other_users(client, db, user):
    other = add_user(db)
    other_id = add_message(db, other)
    assert client.get(MESSAGES).json() == {
        "items": [],
        "has_more": False,
        "next_before": None,
    }
    # 다른 사용자의 ID를 커서로 써도 오류 없이 내 메시지만 온다.
    mine = add_message(db, user)
    page = client.get(MESSAGES, params={"before": str(ObjectId())}).json()
    assert [m["id"] for m in page["items"]] == [str(mine)]
    response = client.get(MESSAGES, params={"before": str(other_id)})
    assert response.status_code == 200


@pytest.mark.parametrize(
    "params",
    [
        {"before": "not-an-id"},
        {"before": "A" * 24},
        {"before": "a" * 23},
        {"limit": 0},
        {"limit": 51},
    ],
)
def test_history_invalid_params(client, user, params):
    assert client.get(MESSAGES, params=params).status_code == 422


def test_history_requires_session(client, db):
    assert client.get(MESSAGES).status_code == 401


# ---- MQTT 접속 정보 ----


def test_issue_credentials(client, db, user, mqtt):
    response = client.post(CREDENTIALS)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert set(body) == {"username", "password", "client_id", "url", "topic"}
    assert re.fullmatch(rf"coopsense-user-{user}-[0-9a-f]{{16}}", body["username"])
    assert body["client_id"] == body["username"]
    assert len(body["password"]) >= 43
    assert body["url"] == "wss://example.com/mqtt"
    topic = f"coopsense/users/{user}/chat"
    assert body["topic"] == topic

    [commands] = mqtt.commands
    assert commands == [
        {
            "command": "createRole",
            "rolename": f"coopsense-user-{user}",
            "acls": [
                {
                    "acltype": "subscribeLiteral",
                    "topic": topic,
                    "priority": 0,
                    "allow": True,
                }
            ],
        },
        {
            "command": "createClient",
            "username": body["username"],
            "password": body["password"],
            "clientid": body["username"],
            "roles": [{"rolename": f"coopsense-user-{user}"}],
        },
    ]

    [doc] = db.mqtt_clients.find({"user_id": user})
    assert doc["username"] == doc["client_id"] == body["username"]
    assert "password" not in doc
    assert body["password"] not in str(doc)
    assert doc["expires_at"] - doc["created_at"] == timedelta(hours=24)

    # 호출마다 새 계정이다.
    again = client.post(CREDENTIALS).json()
    assert again["username"] != body["username"]
    assert again["password"] != body["password"]


def test_existing_role_is_ok(client, db, user, mqtt):
    mqtt.respond = lambda cmd: (
        {"command": cmd["command"], "error": "Role already exists"}
        if cmd["command"] == "createRole"
        else {"command": cmd["command"]}
    )
    assert client.post(CREDENTIALS).status_code == 200


def test_trim_oldest_clients(client, db, user, mqtt):
    """사용자 계정이 MQTT_CLIENTS_PER_USER(테스트 3)를 넘으면 오래된 것부터 지운다."""
    now = datetime.now(UTC)
    for i, name in enumerate(["old-a", "old-b", "old-c"]):
        created = now - timedelta(hours=3 - i)
        db.mqtt_clients.insert_one(
            {
                "user_id": user,
                "username": name,
                "client_id": name,
                "created_at": created,
                "expires_at": created + timedelta(hours=24),
            }
        )
    db.mqtt_clients.insert_one(
        {
            "user_id": add_user(db),
            "username": "other",
            "client_id": "other",
            "created_at": now - timedelta(days=1),
            "expires_at": now + timedelta(hours=1),
        }
    )

    new = client.post(CREDENTIALS).json()["username"]
    assert mqtt.commands[-1] == [{"command": "deleteClient", "username": "old-a"}]
    names = sorted(d["username"] for d in db.mqtt_clients.find({"user_id": user}))
    assert names == sorted(["old-b", "old-c", new])
    assert db.mqtt_clients.count_documents({"username": "other"}) == 1


@pytest.mark.parametrize(
    "respond",
    [
        lambda cmd: (
            {"command": cmd["command"], "error": "Client already exists"}
            if cmd["command"] == "createClient"
            else {"command": cmd["command"]}
        ),
        None,
    ],
    ids=["command-error", "broker-down"],
)
def test_broker_failure(client, db, user, mqtt, respond):
    if respond is None:
        mqtt.error = BrokerError("관리 명령 응답 시간 초과")
    else:
        mqtt.respond = respond
    response = client.post(CREDENTIALS)
    assert response.status_code == 503
    assert response.json() == {"detail": "실시간 알림 서버에 연결할 수 없습니다."}
    assert db.mqtt_clients.count_documents({}) == 0


def test_credentials_require_session(client, db, mqtt):
    assert client.post(CREDENTIALS).status_code == 401
    assert client.get(CREDENTIALS).status_code == 405
    assert mqtt.commands == []


def test_cleanup_expired(client, db, mqtt):
    """만료 계정은 브로커에서 지워졌거나 이미 없을 때만 기록을 지운다."""
    now = datetime.now(UTC)
    user_id = add_user(db)
    for name, expires in [
        ("expired-ok", now - timedelta(minutes=1)),
        ("expired-missing", now - timedelta(minutes=2)),
        ("expired-error", now - timedelta(minutes=3)),
        ("alive", now + timedelta(hours=1)),
    ]:
        db.mqtt_clients.insert_one(
            {
                "user_id": user_id,
                "username": name,
                "client_id": name,
                "created_at": expires - timedelta(hours=24),
                "expires_at": expires,
            }
        )
    errors = {"expired-missing": "Client not found", "expired-error": "Internal"}
    mqtt.respond = lambda cmd: {
        "command": cmd["command"],
        **({"error": errors[cmd["username"]]} if cmd["username"] in errors else {}),
    }

    service = MqttCredentialService(MqttClientRepository(), dynsec)
    assert client.portal.call(service.cleanup_expired) == 2
    left = sorted(d["username"] for d in db.mqtt_clients.find())
    assert left == ["alive", "expired-error"]

    # 브로커가 내려가 있으면 기록을 그대로 둔다.
    mqtt.error = BrokerError("down")
    assert client.portal.call(service.cleanup_expired) == 0
    assert db.mqtt_clients.count_documents({}) == 2


# ---- 회원 관리와 연동 ----


@pytest.fixture
def admin_headers(db):
    admin_id = add_user(db)
    db.users.update_one({"_id": admin_id}, {"$set": {"role": "admin"}})
    return {**session_cookie(admin_id), "origin": "http://localhost:3000"}


def add_mqtt_client(db, user_id, name):
    now = datetime.now(UTC)
    db.mqtt_clients.insert_one(
        {
            "user_id": user_id,
            "username": name,
            "client_id": name,
            "created_at": now,
            "expires_at": now + timedelta(hours=1),
        }
    )


def test_user_delete_removes_chat_data(client, db, admin_headers, mqtt):
    target, other = add_user(db), add_user(db)
    add_message(db, target)
    add_message(db, other)
    add_mqtt_client(db, target, "target-1")
    add_mqtt_client(db, other, "other-1")

    url = f"/api/v1/admin/users/{target}"
    assert client.delete(url, headers=admin_headers).status_code == 204
    assert db.chat_messages.count_documents({"user_id": target}) == 0
    assert db.chat_messages.count_documents({"user_id": other}) == 1
    assert [d["username"] for d in db.mqtt_clients.find()] == ["other-1"]
    sent = [cmd for batch in mqtt.commands for cmd in batch]
    assert {"command": "deleteClient", "username": "target-1"} in sent
    assert {"command": "deleteRole", "rolename": f"coopsense-user-{target}"} in sent


def test_user_disable_removes_mqtt_clients(client, db, admin_headers, mqtt):
    target = add_user(db)
    add_mqtt_client(db, target, "target-1")
    response = client.patch(
        f"/api/v1/admin/users/{target}/status",
        json={"status": "disabled"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert db.mqtt_clients.count_documents({}) == 0
    assert mqtt.commands == [[{"command": "deleteClient", "username": "target-1"}]]


def test_bulk_disable_sends_one_command_when_broker_down(
    client, db, admin_headers, mqtt
):
    """브로커 장애 때 사용자마다 기다리지 않도록 관리 명령은 한 번만 보낸다."""
    targets = [add_user(db) for _ in range(3)]
    for i, target in enumerate(targets):
        add_mqtt_client(db, target, f"target-{i}")
    mqtt.error = BrokerError("down")
    response = client.post(
        "/api/v1/admin/users/bulk-status",
        json={"user_ids": [str(t) for t in targets], "status": "disabled"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert len(response.json()["updated"]) == 3
    [commands] = mqtt.commands
    assert sorted(c["username"] for c in commands) == [
        "target-0",
        "target-1",
        "target-2",
    ]
    # 못 지운 기록은 만료 정리 작업이 나중에 지우도록 남긴다.
    assert db.mqtt_clients.count_documents({}) == 3


def test_user_delete_sends_one_command(client, db, admin_headers, mqtt):
    target = add_user(db)
    add_mqtt_client(db, target, "target-1")
    add_mqtt_client(db, target, "target-2")
    mqtt.error = BrokerError("down")
    response = client.delete(f"/api/v1/admin/users/{target}", headers=admin_headers)
    assert response.status_code == 204
    assert mqtt.commands == [
        [
            {"command": "deleteClient", "username": "target-1"},
            {"command": "deleteClient", "username": "target-2"},
            {"command": "deleteRole", "rolename": f"coopsense-user-{target}"},
        ]
    ]
    assert db.mqtt_clients.count_documents({}) == 2


# ---- 관리 명령 응답 처리 (broker.DynSecAdmin) ----


def test_parse_responses():
    ok = {"command": "createClient", "correlationData": "a"}
    assert broker._parse_responses(json.dumps({"responses": [ok, 1]}).encode()) == [ok]
    for payload in (b"not json", b"[]", b'{"responses": "x"}', None, b""):
        assert broker._parse_responses(payload) == []


class FakeAdminClient:
    """aiomqtt.Client 대신 쓰는 가짜. publish한 명령에 reply(commands)가 돌려준 메시지로 답한다."""

    reply = staticmethod(lambda commands: [])
    sent: ClassVar[list] = []
    last_kwargs: ClassVar[dict] = {}

    def __init__(self, *args, **kwargs):
        FakeAdminClient.last_kwargs = kwargs
        self.replies = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return None

    async def subscribe(self, topic, qos=0):
        assert topic == broker.RESPONSE_TOPIC

    async def publish(self, topic, payload, qos=0):
        assert topic == broker.CONTROL_TOPIC
        commands = json.loads(payload)["commands"]
        FakeAdminClient.sent.append(commands)
        self.replies = FakeAdminClient.reply(commands)

    @property
    def messages(self):
        return self._messages()

    async def _messages(self):
        for payload in self.replies:
            yield SimpleNamespace(payload=payload)
        await asyncio.Event().wait()  # 더 오는 응답이 없다.


@pytest.fixture
def admin_client(monkeypatch):
    FakeAdminClient.sent = []
    monkeypatch.setattr(broker.aiomqtt, "Client", FakeAdminClient)
    monkeypatch.setattr(settings, "mqtt_admin_timeout_seconds", 0.2)
    return FakeAdminClient


def respond(commands, errors=None):
    errors = errors or {}
    return {
        "responses": [
            {
                "command": c["command"],
                "correlationData": c["correlationData"],
                **({"error": errors[c["command"]]} if c["command"] in errors else {}),
            }
            for c in commands
        ]
    }


def test_admin_matches_correlation_data(admin_client):
    """다른 클라이언트의 응답과 깨진 메시지는 건너뛰고, 응답을 명령 순서대로 맞춘다."""

    def reply(commands):
        body = respond(commands, {"createClient": "Client already exists"})
        return [
            b"garbage",
            json.dumps({"responses": [{"command": "x", "correlationData": "other"}]}),
            # 순서를 뒤집어 보내도 명령 순서로 돌려준다.
            json.dumps({"responses": body["responses"][::-1]}),
        ]

    admin_client.reply = staticmethod(reply)
    commands = [
        {"command": "createRole", "rolename": "r"},
        {"command": "createClient", "username": "u"},
    ]
    result = asyncio.run(DynSecAdmin().execute(commands))
    assert [r["command"] for r in result] == ["createRole", "createClient"]
    assert "error" not in result[0]
    assert result[1]["error"] == "Client already exists"
    [sent] = admin_client.sent
    assert [c["command"] for c in sent] == ["createRole", "createClient"]
    assert len({c["correlationData"] for c in sent}) == 2


def test_admin_missing_response_is_broker_error(admin_client):
    """응답 하나가 오지 않으면 MQTT_ADMIN_TIMEOUT_SECONDS 뒤 BrokerError."""
    admin_client.reply = staticmethod(
        lambda commands: [json.dumps(respond(commands[:1]))]
    )
    commands = [{"command": "deleteClient", "username": n} for n in ("a", "b")]
    with pytest.raises(BrokerError):
        asyncio.run(DynSecAdmin().execute(commands))


def test_admin_connection_error_is_broker_error(monkeypatch):
    class Refused(FakeAdminClient):
        async def __aenter__(self):
            raise OSError("connection refused")

    monkeypatch.setattr(broker.aiomqtt, "Client", Refused)
    with pytest.raises(BrokerError):
        asyncio.run(DynSecAdmin().execute([{"command": "listClients"}]))


# ---- TLS 접속 (MQTT_TLS) ----


def assert_tls(context, enabled):
    """켜면 인증서와 호스트 이름을 검증하는 설정, 끄면 평문(None)"""
    if not enabled:
        assert context is None
        return
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True


@pytest.mark.parametrize("enabled", [True, False])
def test_admin_tls(admin_client, monkeypatch, enabled):
    monkeypatch.setattr(settings, "mqtt_tls", enabled)
    admin_client.reply = staticmethod(lambda commands: [json.dumps(respond(commands))])
    asyncio.run(DynSecAdmin().execute([{"command": "listClients"}]))
    assert_tls(admin_client.last_kwargs["tls_context"], enabled)


@pytest.mark.parametrize("enabled", [True, False])
def test_publisher_tls(monkeypatch, enabled):
    monkeypatch.setattr(settings, "mqtt_tls", enabled)

    async def connect_once():
        connected = asyncio.Event()
        captured = {}

        class Client:
            def __init__(self, *args, **kwargs):
                captured.update(kwargs)

            async def __aenter__(self):
                connected.set()
                raise OSError("stop here")

            async def __aexit__(self, *exc):
                return None

        monkeypatch.setattr(broker.aiomqtt, "Client", Client)
        task = asyncio.create_task(broker.MqttPublisher()._connect_loop())
        await asyncio.wait_for(connected.wait(), 5)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        return captured

    assert_tls(asyncio.run(connect_once())["tls_context"], enabled)
