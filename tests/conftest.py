import os
import secrets
import sys
import tempfile
from collections.abc import Iterator
from types import ModuleType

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
    LOG_DIR=tempfile.mkdtemp(prefix="coopsense-test-logs-"),
)

# 무거운 AI 모델을 불러오지 않도록 대체한다.
stub = ModuleType("app.core.rag_chain")
stub.rag_chain = None
stub.format_docs = None
sys.modules["app.core.rag_chain"] = stub

from fastapi.testclient import TestClient

from app.main import app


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
    ):
        database[name].delete_many({})
    return database


@pytest.fixture
def client(db: Database) -> Iterator[TestClient]:
    # Secure 쿠키를 주고받도록 https 주소를 쓴다.
    with TestClient(
        app, base_url="https://testserver", follow_redirects=False
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()
