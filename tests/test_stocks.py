from datetime import UTC, datetime, timedelta

import pytest
from bson import ObjectId

from app.core.security import create_access_token

STOCKS_URL = "/api/v1/stocks"
WATCHLIST_URL = "/api/v1/watchlist/stocks"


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


def add_stock(db, code, name):
    stock_id = ObjectId()
    db.stocks.insert_one({"_id": stock_id, "code": code, "name": name})
    return stock_id


def session(user_id):
    return {"cookie": f"access_token={create_access_token(str(user_id))}"}


@pytest.fixture
def user(client, db):
    user_id = add_user(db)
    client.headers.update(session(user_id))
    return user_id


@pytest.mark.parametrize(
    ("method", "url"),
    [
        ("get", STOCKS_URL),
        ("post", WATCHLIST_URL),
        ("delete", f"{WATCHLIST_URL}/005930"),
    ],
)
def test_requires_session(client, db, method, url):
    response = client.request(method, url, json={"code": "005930"})
    assert response.status_code == 401
    assert response.json() == {"detail": "로그인이 필요합니다."}


DEFAULT_USER_ID = ObjectId("6b13c744939482a011eebcbc")


def add_watchlist(db, user_id, code, name):
    db.watchlist_stocks.insert_one(
        {
            "user_id": user_id,
            "code": code,
            "name": name,
            "created_at": datetime.now(UTC),
        }
    )


def test_watchlist_without_session_returns_default_user(client, db):
    add_watchlist(db, DEFAULT_USER_ID, "005930", "삼성전자")
    add_watchlist(db, ObjectId(), "000660", "SK하이닉스")

    response = client.get(WATCHLIST_URL)

    assert response.status_code == 200
    assert [s["code"] for s in response.json()] == ["005930"]


def test_watchlist_with_session_returns_own_list(client, db, user):
    add_watchlist(db, DEFAULT_USER_ID, "005930", "삼성전자")
    add_watchlist(db, user, "000660", "SK하이닉스")

    response = client.get(WATCHLIST_URL)

    assert [s["code"] for s in response.json()] == ["000660"]


def test_watchlist_with_invalid_token_is_rejected(client, db):
    client.headers.update({"cookie": "access_token=invalid"})
    assert client.get(WATCHLIST_URL).status_code == 401


def test_disabled_user_is_rejected(client, db):
    client.headers.update(session(add_user(db, status="disabled")))
    assert client.get(STOCKS_URL).status_code == 401


def test_list_stocks(client, db, user):
    """이름과 코드가 모두 있는 종목만 코드 순서로 돌려준다."""
    samsung = add_stock(db, "005930", "삼성전자")
    hynix = add_stock(db, "000660", "SK하이닉스")
    add_stock(db, None, "코드 없는 종목")
    add_stock(db, "999999", None)

    response = client.get(STOCKS_URL)
    assert response.status_code == 200
    assert response.json() == [
        {"id": str(hynix), "name": "SK하이닉스", "code": "000660"},
        {"id": str(samsung), "name": "삼성전자", "code": "005930"},
    ]


def test_add_and_list_watchlist(client, db, user):
    add_stock(db, "005930", "삼성전자")
    add_stock(db, "000660", "SK하이닉스")
    assert client.get(WATCHLIST_URL).json() == []

    for code in ("005930", "000660"):
        response = client.post(WATCHLIST_URL, json={"code": code})
        assert response.status_code == 204
        assert response.content == b""

    items = client.get(WATCHLIST_URL).json()
    assert [(i["code"], i["name"]) for i in items] == [
        ("005930", "삼성전자"),
        ("000660", "SK하이닉스"),
    ]
    saved = db.watchlist_stocks.find_one({"code": "005930"})
    assert saved["user_id"] == user
    assert items[0]["id"] == str(saved["_id"])
    assert saved["created_at"] > datetime.now(UTC) - timedelta(minutes=1)


def test_watchlist_is_per_user(client, db, user):
    add_stock(db, "005930", "삼성전자")
    other = session(add_user(db))
    assert client.post(WATCHLIST_URL, json={"code": "005930"}).status_code == 204
    # 다른 사용자도 같은 종목을 따로 등록할 수 있고, 서로의 목록은 섞이지 않는다.
    assert (
        client.post(WATCHLIST_URL, json={"code": "005930"}, headers=other).status_code
        == 204
    )
    assert len(client.get(WATCHLIST_URL).json()) == 1
    assert db.watchlist_stocks.count_documents({}) == 2


def test_add_unknown_code(client, db, user):
    response = client.post(WATCHLIST_URL, json={"code": "000000"})
    assert response.status_code == 404
    assert response.json() == {"detail": "주식을 찾을 수 없습니다."}
    assert db.watchlist_stocks.count_documents({}) == 0


def test_add_duplicate(client, db, user):
    add_stock(db, "005930", "삼성전자")
    assert client.post(WATCHLIST_URL, json={"code": "005930"}).status_code == 204
    response = client.post(WATCHLIST_URL, json={"code": "005930"})
    assert response.status_code == 409
    assert response.json() == {"detail": "이미 관심 주식에 등록된 종목입니다."}
    assert db.watchlist_stocks.count_documents({}) == 1


@pytest.mark.parametrize("body", [{}, {"code": ""}])
def test_add_requires_code(client, db, user, body):
    assert client.post(WATCHLIST_URL, json=body).status_code == 422


def test_remove_watchlist(client, db, user):
    add_stock(db, "005930", "삼성전자")
    add_stock(db, "000660", "SK하이닉스")
    for code in ("005930", "000660"):
        client.post(WATCHLIST_URL, json={"code": code})

    response = client.delete(f"{WATCHLIST_URL}/005930")
    assert response.status_code == 204
    assert response.content == b""
    assert [i["code"] for i in client.get(WATCHLIST_URL).json()] == ["000660"]

    # 지운 종목은 다시 등록할 수 있다.
    assert client.post(WATCHLIST_URL, json={"code": "005930"}).status_code == 204


def test_remove_watchlist_only_own(client, db, user):
    other = add_user(db)
    add_watchlist(db, other, "005930", "삼성전자")

    response = client.delete(f"{WATCHLIST_URL}/005930")
    assert response.status_code == 404
    assert response.json() == {"detail": "관심 주식에 등록되지 않은 종목입니다."}
    # 다른 사용자의 같은 종목은 남아 있다.
    assert db.watchlist_stocks.count_documents({"user_id": other}) == 1


def test_remove_watchlist_not_registered(client, db, user):
    add_stock(db, "005930", "삼성전자")
    response = client.delete(f"{WATCHLIST_URL}/005930")
    assert response.status_code == 404
