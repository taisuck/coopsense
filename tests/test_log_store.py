"""로그의 DB 저장 (#59). 번호는 docs/admin-logs.md 10장의 것이다."""

import asyncio
import json
import logging
import os
import re
import socket
import threading
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import aiomqtt
import httpx
import pytest
import uvicorn
from bson import ObjectId
from bson.errors import InvalidDocument
from fastapi.testclient import TestClient
from pymongo.errors import AutoReconnect, DuplicateKeyError, WriteError
from starlette.requests import Request
from starlette.responses import PlainTextResponse, StreamingResponse
from starlette.routing import Route

from app.core import log_store as log_store_module
from app.core import logger as logger_module
from app.core.config import settings
from app.core.exceptions import ServiceUnavailableError
from app.core.log_entry import PROJECT_ROOT, FileOnly, build_entry
from app.core.log_store import LogStore, LogStoreHandler, log_store
from app.core.logger import setup_logging
from app.main import app
from app.routers.admin_logs.models import ServiceLog
from app.routers.admin_logs.repository import LogRepository
from app.routers.chat import followup, stock_answer, worker
from app.routers.chat.broker import BrokerError, MqttPublisher
from app.routers.chat.models import ChatMessage
from app.routers.chat.service import MqttCredentialService
from app.routers.chat.worker import ChatWorker
from app.routers.mcp.router import McpEndpoint
from app.routers.stock_prices.repository import (
    InstantSeries,
    StockPriceRepository,
    _to_datetime,
)

SECRET = "s3cret-원문"
EXTERNAL = "외부 라이브러리의 로그입니다. 내용은 서버 파일에서 확인하세요."
test_logger = logging.getLogger("app.test_log_store")


@pytest.fixture(autouse=True)
def fast(monkeypatch: pytest.MonkeyPatch) -> None:
    """저장 간격을 줄인다. 앱을 띄우기 전에 바꿔야 한다."""
    monkeypatch.setattr(log_store_module, "POLL_SECONDS", 0.01)
    monkeypatch.setattr(log_store_module, "RETRY_SECONDS", 0.01)


def wait_until(check: Callable[[], bool], timeout: float = 5) -> None:
    deadline = time.monotonic() + timeout
    while not check():
        assert time.monotonic() < deadline, "시간 안에 끝나지 않음"
        time.sleep(0.01)


def saved(db, count: int = 1, **query: Any) -> list[dict[str, Any]]:
    """로그가 count건 저장될 때까지 기다린다. 더 저장되지 않는지도 잠시 본다."""
    wait_until(lambda: db.service_logs.count_documents(query) >= count)
    time.sleep(0.05)
    docs = list(db.service_logs.find(query).sort("_id"))
    assert len(docs) == count, docs
    return docs


def file_text() -> str:
    files = sorted(Path(os.environ["LOG_DIR"]).glob("*.log"))
    return "".join(f.read_text(encoding="utf-8") for f in files)


def dump(doc: dict[str, Any]) -> str:
    return json.dumps(doc, default=str, ensure_ascii=False)


def record_of(
    msg: object, *args: object, name: str = "app.test", exc: Any = None
) -> logging.LogRecord:
    info = (type(exc), exc, exc.__traceback__) if exc else None
    return logging.LogRecord(name, logging.WARNING, __file__, 1, msg, args, info)


def caught(func: Callable[[], object]) -> Exception:
    """func가 낸 예외. 위치 정보가 있다."""
    try:
        func()
    except Exception as exc:  # noqa: BLE001 - 시험용
        return exc
    raise AssertionError("예외가 나지 않음")


# ---- 저장 ----


def test_saved_document(client, db) -> None:
    """1. WARNING 이상만 설계의 모양으로 저장된다."""
    before = datetime.now(UTC)
    test_logger.info("정보")
    test_logger.warning("경고 %d", 1)
    try:
        raise KeyError(SECRET)
    except KeyError:
        test_logger.exception("오류")

    warning, error = saved(db, 2, logger=test_logger.name)
    assert set(warning) == {
        "_id",
        "source",
        "level",
        "occurred_at",
        "logger",
        "message",
        "location",
        "exception",
        "request",
        "schema_version",
    }
    assert (warning["source"], warning["level"]) == ("api", "WARNING")
    assert warning["message"] == "경고 1"
    assert warning["location"]["file"] == "tests/test_log_store.py"
    assert warning["location"]["function"] == "test_saved_document"
    assert warning["exception"] is None and warning["request"] is None
    assert abs((warning["occurred_at"] - before).total_seconds()) < 5
    assert (error["level"], error["message"]) == ("ERROR", "오류")
    assert error["exception"]["type"] == "KeyError"
    assert error["exception"]["frames"][-1]["function"] == "test_saved_document"
    for doc in (warning, error):
        assert ServiceLog.model_validate(doc).id == doc["_id"]


@pytest.fixture
def server(db, monkeypatch: pytest.MonkeyPatch) -> Iterator[httpx.Client]:
    """실제 uvicorn. TestClient는 uvicorn의 예외 기록을 거치지 않는다."""
    # 평소처럼 uvicorn의 기록이 root로 가지 않게 한다. 가면 두 건이 된다.
    monkeypatch.setattr(logging.getLogger("uvicorn"), "propagate", False)
    monkeypatch.setattr(
        app.router,
        "routes",
        [
            Route("/test/boom", _boom),
            Route("/test/late", _late),
            Route("/test/pair/{name}", _pair),
            Route("/test/ok", lambda request: PlainTextResponse("ok")),
            Route("/test/long/{rest:path}", _boom),
            *app.router.routes,
        ],
    )
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    running = uvicorn.Server(uvicorn.Config(app, log_config=None))
    thread = threading.Thread(target=running.run, args=([sock],), daemon=True)
    thread.start()
    wait_until(lambda: running.started, 15)
    with httpx.Client(base_url=f"http://127.0.0.1:{sock.getsockname()[1]}") as http:
        yield http
    running.should_exit = True
    thread.join(10)
    assert not thread.is_alive()


async def _boom(request: Request) -> None:
    raise ValueError(SECRET)


_paired: set[str] = set()


async def _pair(request: Request) -> None:
    """두 요청이 모두 들어온 뒤에 예외를 낸다."""
    _paired.add(request.path_params["name"])
    while len(_paired) < 2:
        await asyncio.sleep(0.01)
    raise ValueError(SECRET)


async def _late(request: Request) -> StreamingResponse:
    async def body():
        yield b"first"
        raise ValueError(SECRET)

    return StreamingResponse(body())


def test_unhandled_exception(server, db) -> None:
    """2. 처리하지 못한 예외는 요청 정보를 붙여 한 건만 저장한다."""
    # 같은 연결을 다시 써도 앞 요청의 경로가 섞이지 않는다.
    assert server.get("/test/ok").text == "ok"
    response = server.get("/test/boom", params={"secret": "query-secret"})
    assert (response.status_code, response.text) == (500, "Internal Server Error")
    (doc,) = saved(db)
    assert (doc["level"], doc["logger"]) == ("ERROR", "uvicorn.error")
    assert doc["message"] == "처리하지 못한 예외"
    assert doc["request"] == {"method": "GET", "path": "/test/boom"}
    assert doc["exception"]["type"] == "ValueError"
    assert doc["exception"]["frames"][-1]["file"] == "tests/test_log_store.py"
    assert doc["exception"]["frames"][-1]["function"] == "_boom"
    assert "secret" not in dump(doc) and SECRET not in dump(doc)
    assert f"ValueError: {SECRET}" in file_text()


def test_unhandled_exceptions_at_once(server, db) -> None:
    """2. 함께 처리하던 요청의 예외에 서로의 경로가 섞이지 않는다."""
    _paired.clear()
    paths = ["/test/pair/a", "/test/pair/b"]
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(server.get, paths))
    assert [r.status_code for r in responses] == [500, 500]
    assert sorted(doc["request"]["path"] for doc in saved(db, 2)) == paths


def test_unhandled_exception_special_cases(server, db, monkeypatch) -> None:
    """3. 응답을 시작한 뒤의 예외, MCP의 예외, 긴 경로"""

    async def fail(self, request):
        raise RuntimeError(SECRET)

    monkeypatch.setattr(McpEndpoint, "_authenticate", fail)
    # 500 응답 뒤 uvicorn이 알리지 않고 연결을 닫으므로 요청마다 새로 연결한다.
    server.headers["connection"] = "close"
    with pytest.raises(httpx.TransportError):
        server.get("/test/late")
    assert server.post("/api/v1/mcp").status_code == 500
    assert server.get("/test/long/" + "a" * 300).status_code == 500

    late, mcp, long = saved(db, 3)
    assert late["request"] == {"method": "GET", "path": "/test/late"}
    assert mcp["request"] == {"method": "POST", "path": "/api/v1/mcp"}
    path = long["request"]["path"]
    assert len(path) == 200 and path.startswith("/test/long/a") and path[-1] == "…"
    assert SECRET not in dump(late) + dump(mcp) + dump(long)


def test_setup_logging_twice(server, db) -> None:
    """4. 로그 설정을 두 번 불러도 우리 로그와 uvicorn의 기록이 한 건씩이다."""
    setup_logging(settings.log_level, os.environ["LOG_DIR"])
    test_logger.warning("한 번")
    assert server.get("/test/boom").status_code == 500
    saved(db, 2)


def test_ttl_index(client, db) -> None:
    """5."""
    index = db.service_logs.index_information()["occurred_at_ttl"]
    assert index["key"] == [("occurred_at", 1)]
    assert index["expireAfterSeconds"] == 2_592_000


# ---- 수준 (#111) ----


@pytest.fixture
def set_level() -> Iterator[Callable[[str], None]]:
    """LOG_LEVEL을 바꾼 것처럼 로그를 다시 설정한다. 끝나면 되돌린다."""
    yield lambda level: setup_logging(level, os.environ["LOG_DIR"])
    setup_logging(settings.log_level, os.environ["LOG_DIR"])


@pytest.mark.parametrize(
    ("level", "ours", "external"),
    [
        ("DEBUG", ["DEBUG", "INFO", "WARNING", "ERROR"], ["WARNING", "ERROR"]),
        ("info", ["INFO", "WARNING", "ERROR"], ["WARNING", "ERROR"]),
        ("WARNING", ["WARNING", "ERROR"], ["WARNING", "ERROR"]),
        ("ERROR", ["ERROR"], ["ERROR"]),
    ],
)
def test_level_setting(set_level, monkeypatch, level, ours, external) -> None:
    """저장 기준은 LOG_LEVEL이다. 외부 라이브러리는 낮춰도 WARNING부터다."""
    store = LogStore()
    monkeypatch.setattr(logger_module, "log_store", store)
    set_level(level)
    for name in ("app.test_level", "httpx"):
        for method in ("debug", "info", "warning", "error"):
            getattr(logging.getLogger(name), method)("글")
    found = [(e["logger"], e["level"]) for e in store._queue]
    assert [lv for name, lv in found if name == "app.test_level"] == ours
    assert [lv for name, lv in found if name == "httpx"] == external


def test_low_levels_leave_room() -> None:
    """INFO와 DEBUG가 대기열을 채워도 경고와 오류는 들어간다."""
    store = LogStore()
    entry = build_entry(record_of("글"))
    for level, count in (("INFO", 300), ("DEBUG", 300), ("WARNING", 600)):
        for _ in range(count):
            store.put({**entry, "level": level})
    levels = [e["level"] for e in store._queue]
    assert [levels.count(x) for x in ("INFO", "DEBUG", "WARNING")] == [300, 200, 500]
    assert store._dropped == 200


def test_low_level_messages(db, set_level, monkeypatch) -> None:
    """INFO와 DEBUG 문장에 서버 경로, 브로커 주소, VM 쿼리가 없다."""
    set_level("DEBUG")

    class Connected:
        messages = property(lambda self: self)

        def __init__(self, *args, **kwargs) -> None: ...
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args) -> None: ...
        def __aiter__(self):
            return self

        async def __anext__(self):
            await asyncio.sleep(3600)

    async def query() -> None:
        body = {"status": "success", "data": {"result": []}}
        transport = httpx.MockTransport(lambda request: httpx.Response(200, json=body))
        async with httpx.AsyncClient(transport=transport) as http:
            repository = StockPriceRepository(http)
            await repository._post("query", {"query": SECRET}, InstantSeries, ())

    monkeypatch.setattr(aiomqtt, "Client", Connected)
    size = len(file_text())
    with TestClient(app):
        asyncio.run(stop_soon(MqttPublisher()._connect_loop()))
        asyncio.run(query())
        wait_until(lambda: db.service_logs.count_documents({"level": "DEBUG"}) >= 1)
    docs = {d["message"]: d["level"] for d in db.service_logs.find()}
    assert docs[f"coopsense API 시작 (log_level=WARNING, log_dir={HIDDEN})"] == "INFO"
    assert docs[f"MQTT 브로커 접속 {HIDDEN}"] == "INFO"
    assert any(m.startswith("VM query 조회 시계열=0 ms=") for m in docs)
    stored = "".join(docs)
    assert SECRET not in stored and settings.mqtt_host not in stored
    # 파일에는 그대로 남는다.
    assert os.environ["LOG_DIR"] in file_text()[size:]
    assert f"{settings.mqtt_host}:{settings.mqtt_port}" in file_text()[size:]


# ---- 원문 ----


def fake_admin(*errors: str | None, raises: Exception | None = None) -> Any:
    async def execute(commands):
        if raises:
            raise raises
        return [{"error": error} if error else {} for error in errors]

    return SimpleNamespace(execute=execute)


def broker_error() -> BrokerError:
    error = BrokerError(f"관리 명령 실패: {SECRET}")
    error.__cause__ = aiomqtt.MqttError(SECRET)
    return error


async def stop_soon(coroutine) -> None:
    """끝나지 않는 작업을 잠시만 실행한다."""
    with pytest.raises(TimeoutError):
        async with asyncio.timeout(0.1):
            await coroutine


MESSAGE_ID, USER_ID = ObjectId(), ObjectId()
ROLE = f"coopsense-user-{USER_ID}"


async def run_worker(monkeypatch, error: Exception, rewritten: bool) -> None:
    async def resolve(message, messages):
        return followup.Asked(SECRET, rewritten=rewritten)

    async def classify(message, text, started):
        return None

    async def generate(question):
        raise error

    async def claim(message_id):
        return ChatMessage(id=message_id, user_id=USER_ID, question=SECRET)

    async def fail(message_id, code):
        return None

    monkeypatch.setattr(followup, "resolve", resolve)
    monkeypatch.setattr(stock_answer, "classify", classify)
    monkeypatch.setattr(worker, "generate_answer", generate)
    messages: Any = SimpleNamespace(claim=claim, fail=fail)
    mqtt: Any = SimpleNamespace(publish=lambda topic, payload: None)
    await ChatWorker(messages, mqtt).process(MESSAGE_ID)


async def worker_failure(monkeypatch) -> None:
    await run_worker(monkeypatch, httpx.ConnectError(SECRET), rewritten=False)


async def worker_failure_rewritten(monkeypatch) -> None:
    await run_worker(monkeypatch, ValueError(SECRET), rewritten=True)


async def broker_connect(monkeypatch) -> None:
    def client(*args, **kwargs):
        raise aiomqtt.MqttError(SECRET)

    monkeypatch.setattr(aiomqtt, "Client", client)
    await stop_soon(MqttPublisher()._connect_loop())


async def broker_send(monkeypatch) -> None:
    async def publish(*args, **kwargs):
        raise aiomqtt.MqttError(SECRET)

    publisher = MqttPublisher()
    publisher._outbox = asyncio.Queue()
    publisher._outbox.put_nowait(("t/users/1/chat", b""))
    publisher._client = SimpleNamespace(publish=publish)
    await stop_soon(publisher._send_loop())


async def create_role(monkeypatch) -> None:
    # 뒤의 저장은 이 시험과 관계없으므로 계정 생성까지 실패시킨다.
    service = MqttCredentialService(None, fake_admin(SECRET, "x"))
    with pytest.raises(ServiceUnavailableError):
        await service.issue(SimpleNamespace(id=USER_ID))


async def create_client(monkeypatch) -> None:
    monkeypatch.setattr("secrets.token_hex", lambda size: SECRET)
    service = MqttCredentialService(None, fake_admin(None, SECRET))
    with pytest.raises(ServiceUnavailableError):
        await service.issue(SimpleNamespace(id=USER_ID))


async def delete_all(monkeypatch) -> None:
    service = MqttCredentialService(None, fake_admin(raises=broker_error()))
    assert await service._delete_on_broker([SECRET], []) == set()


async def delete_client(monkeypatch) -> None:
    service = MqttCredentialService(None, fake_admin(SECRET))
    await service._delete_on_broker([SECRET])


async def delete_role(monkeypatch) -> None:
    service = MqttCredentialService(None, fake_admin(SECRET))
    await service._delete_on_broker([], [ROLE])


async def admin_command(monkeypatch) -> None:
    service = MqttCredentialService(None, fake_admin(raises=broker_error()))
    with pytest.raises(ServiceUnavailableError):
        await service._execute([])


async def vm_time(monkeypatch) -> None:
    with pytest.raises(ServiceUnavailableError):
        _to_datetime(1.2345e20)


async def vm_post(respond: Callable[[httpx.Request], httpx.Response]) -> None:
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
        with pytest.raises(ServiceUnavailableError):
            await StockPriceRepository(http)._post("query", {}, InstantSeries, ())


async def vm_connect(monkeypatch) -> None:
    def respond(request):
        raise httpx.ConnectError(SECRET)

    await vm_post(respond)


async def vm_response(monkeypatch) -> None:
    await vm_post(lambda request: httpx.Response(500, text=SECRET))


MQTT_ERROR = "aiomqtt.exceptions.MqttError"
BROKER_ERROR = "app.routers.chat.broker.BrokerError"
HIDDEN = "(서버 파일 참고)"

# (일으키는 함수, DB 문장, 파일에 남는 글, 예외 종류, 원인)
CALLS = [
    (
        worker_failure,
        f"채팅 처리 실패 id={MESSAGE_ID} code=llm_unavailable: httpx.ConnectError",
        f"id={MESSAGE_ID} code=llm_unavailable: ConnectError('{SECRET}')\nTraceback",
        "httpx.ConnectError",
        [],
    ),
    (
        worker_failure_rewritten,
        f"채팅 처리 실패 id={MESSAGE_ID} code=internal_error: ValueError\n{HIDDEN}",
        f"채팅 처리 실패 id={MESSAGE_ID} code=internal_error: ValueError\n  File ",
        "ValueError",
        [],
    ),
    (
        broker_connect,
        f"MQTT 브로커 연결 실패 또는 끊김 (2초 뒤 재시도): {MQTT_ERROR}",
        f"MQTT 브로커 연결 실패 또는 끊김 (2초 뒤 재시도): MqttError('{SECRET}')\n",
        MQTT_ERROR,
        [],
    ),
    (
        broker_send,
        f"MQTT 알림 발송 실패 topic=t/users/1/chat: {MQTT_ERROR}",
        f"MQTT 알림 발송 실패 topic=t/users/1/chat: MqttError('{SECRET}')\n",
        MQTT_ERROR,
        [],
    ),
    (
        create_role,
        f"MQTT 역할 생성 실패 role={ROLE}: {HIDDEN}",
        f"MQTT 역할 생성 실패 role={ROLE}: {SECRET}\n",
        None,
        [],
    ),
    (
        create_client,
        f"MQTT 계정 생성 실패 username={HIDDEN}: {HIDDEN}",
        f"MQTT 계정 생성 실패 username={ROLE}-{SECRET}: {SECRET}\n",
        None,
        [],
    ),
    (
        delete_all,
        f"MQTT 계정·역할 삭제 실패 (계정 1건, 역할 0건): {BROKER_ERROR}",
        f"MQTT 계정·역할 삭제 실패 (계정 1건, 역할 0건): 관리 명령 실패: {SECRET}\n",
        BROKER_ERROR,
        [MQTT_ERROR],
    ),
    (
        delete_client,
        f"MQTT 계정 삭제 실패 username={HIDDEN}: {HIDDEN}",
        f"MQTT 계정 삭제 실패 username={SECRET}: {SECRET}\n",
        None,
        [],
    ),
    (
        delete_role,
        f"MQTT 역할 삭제 실패 role={ROLE}: {HIDDEN}",
        f"MQTT 역할 삭제 실패 role={ROLE}: {SECRET}\n",
        None,
        [],
    ),
    (
        admin_command,
        f"MQTT 관리 명령 실패: {BROKER_ERROR}",
        f"MQTT 관리 명령 실패: 관리 명령 실패: {SECRET}\n",
        BROKER_ERROR,
        [MQTT_ERROR],
    ),
    (
        vm_time,
        f"VM 응답의 시각이 범위를 벗어남: {HIDDEN}",
        "VM 응답의 시각이 범위를 벗어남: 1.2345e+20\n",
        "OSError|OverflowError|ValueError",
        [],
    ),
    (
        vm_connect,
        "VM query 호출 실패: ConnectError httpx.ConnectError",
        f"VM query 호출 실패: ConnectError {SECRET}\n",
        "httpx.ConnectError",
        [],
    ),
    (
        vm_response,
        f"VM query 오류 응답: 500 {HIDDEN}",
        f"VM query 오류 응답: 500 {SECRET}\n",
        None,
        [],
    ),
]


@pytest.mark.parametrize(
    ("trigger", "message", "in_file", "exc_type", "causes"),
    CALLS,
    ids=[call[0].__name__ for call in CALLS],
)
def test_no_original_text(
    client, db, monkeypatch, trigger, message, in_file, exc_type, causes
) -> None:
    """6. 원문을 남기던 13곳. DB에는 없고 파일의 글은 전과 같다."""
    size = len(file_text())
    asyncio.run(trigger(monkeypatch))
    (doc,) = saved(db, message=message)
    everything = "".join(dump(d) for d in db.service_logs.find())
    assert SECRET not in everything and "1.2345e+20" not in everything
    assert PROJECT_ROOT.name + "/app" not in everything

    text = file_text()[size:]
    assert in_file in text
    if trigger is worker_failure_rewritten:
        assert SECRET not in text  # 파일에도 일부러 남기지 않는 곳
    if exc_type is None:
        assert doc["exception"] is None
    else:
        assert re.fullmatch(exc_type, doc["exception"]["type"])
        assert doc["exception"]["causes"] == causes


def test_causes() -> None:
    """7. 원인의 종류만 바로 앞부터 남기고, 돌고 돌아도 끝난다."""

    def chained() -> None:
        try:
            try:
                raise OSError(SECRET)
            except OSError as exc:
                raise KeyError(SECRET) from exc
        except KeyError:
            raise httpx.ConnectError(SECRET)

    entry = build_entry(record_of("x", exc=caught(chained)))
    assert entry["exception"]["type"] == "httpx.ConnectError"
    assert entry["exception"]["causes"] == ["KeyError", "OSError"]
    assert SECRET not in dump(entry)

    def causes(exc: BaseException) -> list[str]:
        return build_entry(record_of("%s", exc))["exception"]["causes"]

    first, second = ValueError(), TypeError()
    first.__cause__, second.__cause__ = second, first
    assert causes(first) == ["TypeError"]

    hidden = ValueError()
    hidden.__context__, hidden.__suppress_context__ = OSError(), True
    assert causes(hidden) == []
    assert causes(ExceptionGroup("x", [KeyError(), OSError()])) == ["KeyError"]

    top = current = ValueError()
    for _ in range(9):
        current.__cause__ = ValueError()
        current = current.__cause__
    assert len(causes(top)) == 5


class Unprintable:
    def __str__(self) -> str:
        raise RuntimeError(SECRET)


@pytest.mark.parametrize(
    ("msg", "args", "expected"),
    [
        ("%s", (ValueError(SECRET),), "ValueError"),
        ("%r", (httpx.ConnectError(SECRET),), "httpx.ConnectError"),
        ("%(e)s %(n)d", ({"e": ValueError(SECRET), "n": 3},), "ValueError 3"),
        ("%s", ({"question": SECRET},), "<dict>"),
        ("%r", ({"question": SECRET},), "<dict>"),
        ("%s", ([ValueError(SECRET)],), "<list>"),
        ("%s", (Unprintable(),), f"<{Unprintable.__module__}.Unprintable>"),
        (ValueError(SECRET), (), "ValueError"),
        ("%r %.3s", (FileOnly(SECRET), FileOnly(SECRET)), f"{HIDDEN} (서버"),
        ("%d", (FileOnly(SECRET),), "%d"),
        ("%s %s", (SECRET,), "%s %s"),
        ("%s %s %.1f %r", ("글", USER_ID, 1.25, None), f"글 {USER_ID} 1.2 None"),
        ("100%", (), "100%"),
        ("%s", ("\ud800",), "?"),
        ("%s", ("a" * 1001,), "a" * 999 + "…"),
    ],
)
def test_safe_message(msg, args, expected) -> None:
    """8. 예외와 내용을 모르는 값은 종류만 남는다."""
    entry = build_entry(record_of(msg, *args))
    assert entry["message"] == expected
    assert SECRET not in dump(entry)


def test_external_loggers(client, db, monkeypatch) -> None:
    """9. 외부 로거의 문장은 저장하지 않는다."""
    monkeypatch.setattr(logging.getLogger("uvicorn"), "propagate", False)
    size = len(file_text())
    logging.getLogger("httpx").warning("주소 %s", SECRET)
    # uvicorn은 시작 실패의 오류 내용 전체를 문장으로 남긴다.
    logging.getLogger("uvicorn.error").error(f"Traceback\nValueError: {SECRET}")
    docs = saved(db, 2)
    assert [d["logger"] for d in docs] == ["httpx", "uvicorn.error"]
    assert {d["message"] for d in docs} == {EXTERNAL}
    assert SECRET not in dump(docs[0]) + dump(docs[1])
    assert file_text()[size:].count(SECRET) == 2


def test_files_and_frames() -> None:
    """10. 전체 경로를 저장하지 않고, 긴 위치는 앞 5개와 뒤 25개만 남긴다."""

    def deep(n: int) -> None:
        if n:
            deep(n - 1)
        json.loads("{")

    entry = build_entry(record_of("x", exc=caught(lambda: deep(40))))
    frames = entry["exception"]["frames"]
    # caught, lambda, deep 41번, json의 loads·decode·raw_decode
    total = 2 + 41 + 3
    assert (len(frames), entry["exception"]["omitted_frames"]) == (30, total - 30)
    assert [f["function"] for f in frames[:3]] == ["caught", "<lambda>", "deep"]
    assert (frames[-1]["file"], frames[-1]["function"]) == (
        "json/decoder.py",
        "raw_decode",
    )
    assert frames[0]["file"] == "tests/test_log_store.py"

    library = caught(lambda: httpx.get("bad://x"))
    files = {
        f["file"] for f in build_entry(record_of("%s", library))["exception"]["frames"]
    }
    assert "httpx/_api.py" in files
    assert not any(":" in f or f.startswith("/") for f in files)

    record = record_of("x")
    for path, expected in {
        str(PROJECT_ROOT / "app" / "main.py"): "app/main.py",
        str(PROJECT_ROOT / ".venv/Lib/site-packages/a/b.py"): "a/b.py",
        "/other/server/folder/file.py": "file.py",
        "C:\\other\\file.py": "file.py",
        str(PROJECT_ROOT / ("d" * 300) / "f.py"): "d" * 195 + "/f.py",
    }.items():
        record.pathname = path
        assert build_entry(record)["location"]["file"] == expected


def test_record_is_not_changed() -> None:
    """11. 다른 핸들러가 볼 record를 바꾸지 않는다."""
    record = record_of("%s %s", FileOnly(SECRET), ValueError(SECRET), exc=ValueError())
    before = dict(record.__dict__)
    store = LogStore()
    LogStoreHandler(store).handle(record)
    assert len(store._queue) == 1
    assert record.__dict__.keys() == before.keys()
    assert all(record.__dict__[key] is value for key, value in before.items())
    assert record.getMessage() == f"{SECRET} {SECRET}"


# ---- 실패 ----


def put(store: LogStore, *messages: object) -> None:
    for message in messages:
        store.put(build_entry(record_of("%s", message)))


def messages_of(entries) -> list[str]:
    return [entry["message"] for entry in entries]


async def run_until(store: LogStore, save, check: Callable[[], bool]) -> None:
    """check가 참이 될 때까지 저장 작업을 실행한 뒤 멈춘다."""
    store.start(save)
    async with asyncio.timeout(5):
        while not check():
            await asyncio.sleep(0.005)
    await store.stop()


def test_response_does_not_wait_for_save(db, monkeypatch) -> None:
    """12. 저장이 멈춰 있어도 응답이 같고, 종료도 제한 시간 뒤 이어진다 (17)."""

    async def stuck(self, entry):
        await asyncio.sleep(3600)

    monkeypatch.setattr(LogRepository, "insert", stuck)
    monkeypatch.setattr(log_store_module, "STOP_TIMEOUT_SECONDS", 0.3)
    with TestClient(app) as client:
        test_logger.warning("저장되지 않음")
        time.sleep(0.05)
        started = time.monotonic()
        response = client.get("/api/v1/admin/logs")
        assert time.monotonic() - started < 1
        assert (response.status_code, response.json()) == (
            401,
            {"detail": "로그인이 필요합니다."},
        )
        started = time.monotonic()
    assert 0.2 < time.monotonic() - started < 3
    test_logger.warning("종료 뒤의 로그")
    assert not log_store._queue
    assert db.service_logs.count_documents({}) == 0


def test_failure_is_not_queued(caplog, monkeypatch) -> None:
    """13. 저장 실패의 로그는 대기열에 넣지 않고 1분에 한 번만 남긴다."""
    clock = SimpleNamespace(now=1000.0)
    monkeypatch.setattr(
        log_store_module, "time", SimpleNamespace(monotonic=lambda: clock.now)
    )
    store = LogStore()
    handler = LogStoreHandler(store)
    logging.getLogger().addHandler(handler)
    calls = []

    async def save(entry):
        calls.append(entry["_id"])
        logging.getLogger("pymongo.topology").warning("드라이버")
        raise AutoReconnect(SECRET)

    def reports() -> int:
        return caplog.text.count("로그를 DB에 저장하지 못함 (대기 1건, 버림 0건)")

    async def scenario() -> None:
        put(store, "하나")
        store.start(save)
        async with asyncio.timeout(5):
            while len(calls) < 5:
                await asyncio.sleep(0.005)
            assert reports() == 1
            clock.now += 61
            while reports() < 2:
                await asyncio.sleep(0.005)
            assert messages_of(store._queue) == ["하나"]
        await store.stop()

    try:
        asyncio.run(scenario())
    finally:
        logging.getLogger().removeHandler(handler)
    assert len(set(calls)) == 1  # 다시 시도할 때도 같은 ID


def test_retry(client, db) -> None:
    """14. 다시 되면 원래 시각과 ID로 한 번씩 저장한다. 저장 뒤의 연결 오류도 본다."""
    store = LogStore()
    put(store, "a", "b", "c")
    entries = list(store._queue)
    collection = db.service_logs
    failures = iter(["before", "after"])

    async def save(entry):
        kind = next(failures, None)
        if kind == "before":
            raise AutoReconnect("저장 전")
        collection.insert_one(entry)
        if kind == "after":
            raise AutoReconnect("저장 뒤")

    asyncio.run(run_until(store, save, lambda: not store._queue))
    docs = saved(db, 3, logger="app.test")
    assert [d["_id"] for d in docs] == [e["_id"] for e in entries]
    for doc, entry in zip(docs, entries, strict=True):
        assert abs((doc["occurred_at"] - entry["occurred_at"]).total_seconds()) < 0.001


def test_queue_limit() -> None:
    """15. 가득 차면 새 로그를 버리고, 다시 저장될 때 버린 수를 한 건으로 남긴다."""
    store = LogStore()
    put(store, *range(1003))
    assert (len(store._queue), store._dropped) == (1000, 3)
    done = []

    async def save(entry):
        done.append(entry)

    asyncio.run(run_until(store, save, lambda: len(done) == 1001))
    assert messages_of(done[:1000]) == [str(n) for n in range(1000)]
    assert done[-1]["message"] == "저장하지 못한 로그 3건"
    assert (done[-1]["level"], done[-1]["logger"]) == ("WARNING", "app.core.log_store")
    assert len(done) == 1001


@pytest.mark.parametrize(
    "error", [InvalidDocument("x"), WriteError("거절"), DuplicateKeyError("중복")]
)
def test_bad_entry_is_skipped(error, caplog) -> None:
    """16. 저장할 수 없는 한 건만 버리고 다음 건을 저장한다. 버린 수에는 넣지 않는다."""
    store = LogStore()
    put(store, "나쁨", "좋음")
    done = []

    async def save(entry):
        if entry["message"] == "나쁨":
            raise error
        done.append(entry)

    asyncio.run(run_until(store, save, lambda: not store._queue))
    assert messages_of(done) == ["좋음"]
    # 중복은 이미 저장된 것이므로 버렸다고 알리지 않는다.
    is_reported = "저장할 수 없는 로그 한 건을 버림" in caplog.text
    assert is_reported is not isinstance(error, DuplicateKeyError)


def test_before_start_and_at_shutdown(db, monkeypatch) -> None:
    """17. DB 연결 전과 종료 직전의 로그를 저장하고, 닫은 뒤의 로그는 넣지 않는다."""

    async def stop_chat():
        test_logger.warning("종료 직전")

    monkeypatch.setattr("app.main.stop_chat", stop_chat)
    # 앞의 시험이 닫은 대기열을 처음 상태로 만든다.
    monkeypatch.setattr(log_store, "_closed", False)
    test_logger.warning("연결 전")
    with TestClient(app):
        pass
    test_logger.warning("종료 뒤")
    docs = saved(db, 2, logger=test_logger.name)
    assert messages_of(docs) == ["연결 전", "종료 직전"]
    assert not log_store._queue


def test_startup_failure_after_connect(db, monkeypatch) -> None:
    """17. DB에 연결한 뒤 시작에 실패해도 그때까지의 로그를 저장한다."""

    async def start_chat():
        test_logger.warning("시작 중")
        raise RuntimeError("시작 실패")

    monkeypatch.setattr("app.main.start_chat", start_chat)
    with pytest.RaisesGroup(RuntimeError), TestClient(app):
        pass
    saved(db, message="시작 중")


def test_threads() -> None:
    """18. 여러 스레드에서 넣어도 빠지지 않고 ID가 대기열 순서대로 커진다."""
    store = LogStore()
    threads = [
        threading.Thread(target=put, args=(store, *range(150))) for _ in range(8)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    ids = [entry["_id"] for entry in store._queue]
    assert (len(ids), store._dropped) == (1000, 200)
    assert ids == sorted(set(ids))
