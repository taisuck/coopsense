from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from bson import ObjectId

from app.core.security import create_access_token

URL = "/api/v1/llm/stream"


async def fake_astream(question):
    yield {"context": [SimpleNamespace(metadata={"page": page}) for page in (6, 2, 6)]}
    for token in ("안녕", "하세요"):
        yield {"answer": token}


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


@pytest.fixture
def logged_in(client, db):
    client.headers.update(session_cookie(add_user(db)))


@pytest.fixture
def chain(monkeypatch):
    called = []

    async def astream(question):
        called.append(question)
        async for chunk in fake_astream(question):
            yield chunk

    monkeypatch.setattr(
        "app.routers.llm.service.rag_chain", SimpleNamespace(astream=astream)
    )
    return called


def test_stream(client, logged_in, chain):
    """답변 조각, 페이지 번호, 종료 신호가 순서대로 온다."""
    response = client.post(URL, json={"question": "질문"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/event-stream; charset=utf-8"
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["x-accel-buffering"] == "no"
    assert response.text == (
        'data: {"type": "token", "content": "안녕"}\n\n'
        'data: {"type": "token", "content": "하세요"}\n\n'
        'data: {"type": "sources", "pages": [3, 7]}\n\n'
        "data: [DONE]\n\n"
    )


def test_stream_error_closes_without_done(client, logged_in, monkeypatch):
    """답변 도중 오류가 나면 받은 조각까지만 보내고 [DONE] 없이 닫는다."""

    async def astream(question):
        yield {"answer": "중간"}
        raise ConnectionError("ollama down")

    monkeypatch.setattr(
        "app.routers.llm.service.rag_chain", SimpleNamespace(astream=astream)
    )
    response = client.post(URL, json={"question": "질문"})
    assert response.status_code == 200
    assert response.text == 'data: {"type": "token", "content": "중간"}\n\n'


def test_question_is_required(client, logged_in):
    assert client.post(URL, json={}).status_code == 422


@pytest.mark.parametrize(
    "headers",
    [{}, {"cookie": "access_token=not-a-token"}],
    ids=["no-session", "bad-token"],
)
def test_requires_session(client, db, chain, headers):
    """로그인 세션이 없으면 모델을 부르지 않고 401을 돌려준다."""
    response = client.post(URL, json={"question": "질문"}, headers=headers)
    assert response.status_code == 401
    assert chain == []


def test_disabled_user_is_rejected(client, db, chain):
    headers = session_cookie(add_user(db, status="disabled"))
    response = client.post(URL, json={"question": "질문"}, headers=headers)
    assert response.status_code == 401
    assert chain == []
