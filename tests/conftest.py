import json
import os
import secrets
import sys
import tempfile
from collections.abc import Callable, Iterator
from types import ModuleType
from typing import Any

import pytest
from pymongo import MongoClient
from pymongo.database import Database

# 설정보다 먼저 값을 정해 .env의 운영 DB를 절대 쓰지 않게 한다.
MONGO_URL = "mongodb://localhost:27017"
mongo: MongoClient = MongoClient(
    MONGO_URL, tz_aware=True, serverSelectionTimeoutMS=3000
)
DB_NAME = "coopsense_test"
if DB_NAME in mongo.list_database_names():
    # 이미 있는 DB는 건드리지 않는다.
    DB_NAME = f"coopsense_test_{secrets.token_hex(4)}"

os.environ.update(
    MONGODB_URL=MONGO_URL,
    MONGODB_DB=DB_NAME,
    JWT_SECRET_KEY="test-only-" + secrets.token_hex(32),
    GOOGLE_CLIENT_ID="test-client",
    GOOGLE_CLIENT_SECRET="test-only",
    FRONTEND_URLS='{"web": "http://localhost:3000", "manage": "http://localhost:3001"}',
    DEFAULT_FRONTEND="web",
    ALLOWED_ORIGINS='["http://localhost:3000"]',
    COOKIE_SECURE="true",
    # 테스트 로그가 실제 logs/ 폴더에 섞이지 않게 임시 폴더에 남긴다.
    # 앱의 INFO 로그가 DB의 로그 수를 세는 시험에 섞이지 않게 한다.
    LOG_LEVEL="WARNING",
    LOG_DIR=tempfile.mkdtemp(prefix="coopsense-test-logs-"),
    # 채팅. 실제 브로커에는 접속하지 않는다 (아래 mqtt 픽스처가 가짜로 바꾼다).
    LLM_TIMEOUT_SECONDS="600",
    CHAT_WORKER_CONCURRENCY="1",
    CHAT_QUEUE_LIMIT="20",
    MQTT_HOST="mqtt.invalid",
    MQTT_PORT="1883",
    MQTT_USERNAME="test-service",
    MQTT_PASSWORD="test-only",
    MQTT_ADMIN_USERNAME="test-admin",
    MQTT_ADMIN_PASSWORD="test-only",
    MQTT_PUBLIC_URL="wss://example.com/mqtt",
    MQTT_TOPIC_PREFIX="coopsense",
    MQTT_ADMIN_TIMEOUT_SECONDS="5",
    MQTT_CLIENT_TTL_HOURS="24",
    MQTT_CLIENTS_PER_USER="3",
    # 시세. 실제 VM에는 접속하지 않는다 (test_stock_prices.py가 가짜로 바꾼다).
    VM_URL="http://vm.invalid:8428",
    VM_USERNAME="",
    VM_PASSWORD="",
    VM_TIMEOUT_SECONDS="5",
    STOCK_MARKET_OPEN="09:00",
    STOCK_MARKET_CLOSE="15:30",
    CHAT_STOCK_ENABLED="false",
    CHAT_FOLLOWUP_ENABLED="false",
)

# 무거운 AI 모델을 불러오지 않도록 대체한다.
stub = ModuleType("app.core.rag_chain")
stub.rag_chain = None
stub.format_docs = None
sys.modules["app.core.rag_chain"] = stub

from fastapi.testclient import TestClient

from app.main import app
from app.routers.chat.broker import dynsec, publisher


@pytest.fixture(scope="session", autouse=True)
def drop_test_db() -> Iterator[None]:
    yield
    mongo.drop_database(DB_NAME)
    mongo.close()


@pytest.fixture
def db() -> Database:
    database = mongo[DB_NAME]
    for name in (
        "users",
        "identities",
        "refresh_tokens",
        "stocks",
        "watchlist_stocks",
        "api_keys",
        "chat_messages",
        "mqtt_clients",
        "service_logs",
    ):
        database[name].delete_many({})
    return database


class FakeMqtt:
    """가짜 MQTT. 보낸 알림과 관리 명령을 기록한다."""

    def __init__(self) -> None:
        self.published: list[tuple[str, dict[str, Any]]] = []
        self.commands: list[list[dict[str, Any]]] = []
        # 명령 하나에 대한 응답을 만든다. 테스트가 바꿔 오류 응답을 흉내 낸다.
        self.respond: Callable[[dict[str, Any]], dict[str, Any]] = lambda cmd: {
            "command": cmd["command"]
        }
        # 값이 있으면 관리 명령이 이 예외로 실패한다 (브로커 장애).
        self.error: Exception | None = None

    def publish(self, topic: str, payload: bytes) -> None:
        self.published.append((topic, json.loads(payload)))

    async def execute(self, commands: list[dict[str, Any]]) -> list[dict[str, Any]]:
        self.commands.append(commands)
        if self.error is not None:
            raise self.error
        return [self.respond(cmd) for cmd in commands]


async def _noop() -> None:
    return None


@pytest.fixture(autouse=True)
def mqtt(monkeypatch: pytest.MonkeyPatch) -> FakeMqtt:
    """실제 브로커에 접속하지 않도록 MQTT 발송기와 관리 명령을 가짜로 바꾼다."""
    fake = FakeMqtt()
    monkeypatch.setattr(publisher, "start", _noop)
    monkeypatch.setattr(publisher, "stop", _noop)
    monkeypatch.setattr(publisher, "publish", fake.publish)
    monkeypatch.setattr(dynsec, "execute", fake.execute)
    return fake


@pytest.fixture
def client(db: Database) -> Iterator[TestClient]:
    # Secure 쿠키를 주고받도록 https 주소를 쓴다.
    with TestClient(
        app, base_url="https://testserver", follow_redirects=False
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()
