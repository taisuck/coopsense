"""관리자 로그 조회 API (#59). 번호는 docs/admin-logs.md 10장의 것이다."""

from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo.errors import OperationFailure

from app.core.logger import KST
from app.routers.admin_logs.models import ServiceLog
from tests.test_stocks import add_user, session

URL = "/api/v1/admin/logs"


def add_log(db, message: str = "문장", **fields: Any) -> ObjectId:
    doc = {
        "_id": ObjectId(),
        "source": "api",
        "level": "WARNING",
        "occurred_at": datetime.now(UTC),
        "logger": "app.test",
        "message": message,
        "location": {"file": "app/main.py", "line": 1, "function": "f"},
        "exception": None,
        "request": None,
        "schema_version": 1,
        **fields,
    }
    db.service_logs.insert_one(doc)
    return doc["_id"]


@pytest.fixture
def admin(client, db) -> None:
    user_id = add_user(db)
    db.users.update_one({"_id": user_id}, {"$set": {"role": "admin"}})
    client.headers.update(session(user_id))


def found(client, **params: Any) -> list[str]:
    response = client.get(URL, params=params)
    assert response.status_code == 200, response.text
    return [item["message"] for item in response.json()["items"]]


def test_permissions(client, db) -> None:
    """19. 잘못된 값이 있어도 권한을 먼저 본다."""
    for headers in ({}, {"X-API-Key": "csk_test"}):
        response = client.get(URL, params={"limit": 0}, headers=headers)
        assert response.status_code == 401
        assert response.json() == {"detail": "로그인이 필요합니다."}
    response = client.get(URL, params={"limit": 0}, headers=dict(session(add_user(db))))
    assert response.status_code == 403
    assert response.json() == {"detail": "관리자 권한이 필요합니다."}


def test_response(client, db, admin) -> None:
    assert client.get(URL).json() == {
        "items": [],
        "has_more": False,
        "next_before": None,
    }
    location = {"file": "app/main.py", "line": 1, "function": "f"}
    exception = {
        "type": "KeyError",
        "causes": ["OSError"],
        "frames": [location],
        "omitted_frames": 0,
    }
    request = {"method": "GET", "path": "/api/v1/x"}
    at = datetime(2026, 12, 30, 5, 3, 22, 123000, UTC)
    log_id = add_log(db, occurred_at=at, exception=exception, request=request)
    assert client.get(URL).json()["items"] == [
        {
            "id": str(log_id),
            "source": "api",
            "level": "WARNING",
            "occurred_at": "2026-12-30T05:03:22.123000Z",
            "logger": "app.test",
            "message": "문장",
            "location": location,
            "exception": exception,
            "request": request,
        }
    ]


def test_pages(client, db, admin) -> None:
    """20. 같은 초의 로그도, 사이에 새 로그가 생겨도 빠지거나 겹치지 않는다."""
    at = datetime.now(UTC)
    ids = [str(add_log(db, occurred_at=at)) for _ in range(5)]
    seen, params = [], {"limit": 2}
    while True:
        page = client.get(URL, params=params).json()
        seen += [item["id"] for item in page["items"]]
        add_log(db, "새 로그")
        if not page["has_more"]:
            break
        assert page["next_before"] == seen[-1]
        params["before"] = page["next_before"]
    assert page["next_before"] is None
    assert seen == ids[::-1]


def test_filters(client, db, admin) -> None:
    """21."""

    def at(day: int, *clock: int) -> datetime:
        return datetime(2026, 12, day, *clock, tzinfo=KST)

    add_log(db, "전날 끝", occurred_at=at(28, 23, 59, 59, 999000))
    add_log(db, "첫 순간", occurred_at=at(29, 0, 0, 0), level="ERROR")
    add_log(db, "끝 순간", occurred_at=at(29, 23, 59, 59, 999000))
    add_log(db, "다음 날", occurred_at=at(30, 0, 0, 0), level="ERROR")

    day = "2026-12-29"
    assert found(client, level="ERROR") == ["다음 날", "첫 순간"]
    assert found(client, date_from=day, date_to=day) == ["끝 순간", "첫 순간"]
    assert found(client, date_from=day) == ["다음 날", "끝 순간", "첫 순간"]
    assert found(client, date_to=day) == ["끝 순간", "첫 순간", "전날 끝"]
    assert found(client, date_from="2000-01-01", date_to="2099-12-31", limit=1) == [
        "다음 날"
    ]
    both = {"date_from": day, "date_to": day, "q": "순간"}
    assert found(client, level="ERROR", **both) == ["첫 순간"]
    assert found(client, level="CRITICAL", **both) == []


def test_search(client, db, admin) -> None:
    """21. 다섯 항목을 대소문자 구분 없이, 특수문자도 글자 그대로 찾는다."""
    exception = {
        "type": "httpx.ConnectError",
        "causes": ["builtin.OSError"],
        "frames": [{"file": "hidden.py", "line": 1, "function": "f"}],
        "omitted_frames": 0,
    }
    add_log(db, r"특수 .*( [a] C:\x a b#")
    add_log(db, "로거", logger="app.routers.Chat")
    add_log(db, "예외", exception=exception)
    add_log(db, "경로", request={"method": "GET", "path": "/api/v1/Stocks"})

    special = [r"특수 .*( [a] C:\x a b#"]
    for q in (".*", "(", "[a]", "\\", "a b#", "c:"):
        assert found(client, q=q) == special
    assert found(client, q="routers.chat") == ["로거"]
    assert found(client, q="connecterror") == ["예외"]
    assert found(client, q="OSERROR") == ["예외"]
    assert found(client, q="v1/stocks") == ["경로"]
    assert found(client, q="hidden.py") == []
    assert len(found(client, q="  ")) == 4
    assert found(client, q="  경로 " + " " * 100) == ["경로"]
    assert found(client, q="가" * 100) == []


def test_low_levels(client, db, admin) -> None:
    """INFO와 DEBUG도 조회하고 거른다 (#111)."""
    for level in ("DEBUG", "INFO", "WARNING"):
        add_log(db, level, level=level)
    assert found(client) == ["WARNING", "INFO", "DEBUG"]
    assert found(client, level="INFO") == ["INFO"]
    assert found(client, level="DEBUG") == ["DEBUG"]


@pytest.mark.parametrize(
    "params",
    [
        {"level": "TRACE"},
        {"level": "error"},
        {"date_from": "20261229"},
        {"date_from": "2026-12-29T00:00:00"},
        {"date_from": "1766966400"},
        {"date_from": ""},
        {"date_to": "2026-02-30"},
        {"date_from": "1999-12-31"},
        {"date_to": "2100-01-01"},
        {"date_from": "2026-12-30", "date_to": "2026-12-29"},
        {"before": "abc"},
        {"before": ""},
        {"q": "가" * 101},
        {"q": "a\0b"},
        {"limit": 0},
        {"limit": 101},
    ],
)
def test_invalid_params(client, admin, params) -> None:
    """22."""
    response = client.get(URL, params=params)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)


def test_db_error(client, admin, monkeypatch) -> None:
    """23. 읽기 오류의 원문은 응답에 없다."""

    def fail(*args, **kwargs):
        raise OperationFailure("s3cret")

    monkeypatch.setattr(ServiceLog, "find", fail)
    response = client.get(URL)
    assert response.status_code == 503
    assert response.json() == {
        "detail": "로그를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요."
    }
