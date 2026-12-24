from datetime import UTC, datetime, timedelta

import pytest
from bson import ObjectId

from app.core.security import create_access_token, hash_token
from app.routers.api_keys.service import MAX_ACTIVE_KEYS

URL = "/api/v1/api-keys"
ADMIN_URL = "/api/v1/admin/api-keys"
WATCHLIST_URL = "/api/v1/watchlist/stocks"


def add_user(db, role="user", status="active"):
    now = datetime.now(UTC)
    user_id = ObjectId()
    db.users.insert_one(
        {
            "_id": user_id,
            "email": None,
            "email_verified": False,
            "name": None,
            "role": role,
            "status": status,
            "schema_version": 1,
            "created_at": now,
            "updated_at": now,
        }
    )
    return user_id


def session(user_id):
    return {"cookie": f"access_token={create_access_token(str(user_id))}"}


def issue(client, user_id, **data):
    body = {"name": "내 봇용 키", "scopes": ["watchlist:read"], **data}
    response = client.post(URL, json=body, headers=session(user_id))
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def user(client, db):
    user_id = add_user(db)
    client.headers.update(session(user_id))
    return user_id


def test_requires_session(client, db):
    assert client.get(URL).status_code == 401
    assert (
        client.post(URL, json={"name": "a", "scopes": ["stocks:read"]}).status_code
        == 401
    )


def test_create(client, db, user):
    body = issue(client, user, scopes=["stocks:read", "feed:write"], expires_in_days=30)
    key = body["key"]
    assert key.startswith("cs_live_") and len(key) >= 8 + 43
    assert body["prefix"] == key[:12]
    assert body["status"] == "active" and body["user_id"] == str(user)
    assert body["rate_limit"] == {"per_minute": 60}
    assert "key_hash" not in body
    expires = datetime.fromisoformat(body["expires_at"])
    assert timedelta(days=29) < expires - datetime.now(UTC) <= timedelta(days=30)

    # 원문은 저장하지 않고 해시만 저장한다.
    doc = db.api_keys.find_one({"_id": ObjectId(body["id"])})
    assert doc["key_hash"] == hash_token(key)
    assert key not in str(doc)

    # 원문 키는 다시 조회할 수 없다.
    detail = client.get(f"{URL}/{body['id']}").json()
    assert "key" not in detail and "key_hash" not in detail
    assert issue(client, user)["expires_at"] is None


@pytest.mark.parametrize(
    "bad",
    [
        {"name": "", "scopes": ["stocks:read"]},
        {"name": "a" * 51, "scopes": ["stocks:read"]},
        {"name": "a", "scopes": []},
        {"name": "a", "scopes": ["unknown"]},
        {"name": "a", "scopes": ["stocks:read", "stocks:read"]},
        {"name": "a", "scopes": ["stocks:read"], "expires_in_days": 0},
        {"name": "a", "scopes": ["stocks:read"], "expires_in_days": 366},
    ],
)
def test_create_validation(client, db, user, bad):
    assert client.post(URL, json=bad).status_code == 422


def test_create_limit(client, db, user):
    db.api_keys.insert_many(
        [
            {
                "user_id": user,
                "name": "k",
                "prefix": "cs_live_xxxx",
                "key_hash": str(ObjectId()),
                "scopes": ["stocks:read"],
                "status": "active",
                "created_at": datetime.now(UTC),
            }
            for _ in range(MAX_ACTIVE_KEYS)
        ]
    )
    response = client.post(URL, json={"name": "a", "scopes": ["stocks:read"]})
    assert response.status_code == 409


def test_list_and_detail(client, db, user):
    first = issue(client, user, name="첫째")
    second = issue(client, user, name="둘째")
    other = issue(client, add_user(db))
    assert [k["name"] for k in client.get(URL).json()] == ["둘째", "첫째"]
    client.delete(f"{URL}/{first['id']}")
    assert [k["name"] for k in client.get(URL, params={"status": "active"}).json()] == [
        "둘째"
    ]
    assert [
        k["name"] for k in client.get(URL, params={"status": "revoked"}).json()
    ] == ["첫째"]
    assert client.get(f"{URL}/{second['id']}").json()["name"] == "둘째"
    # 다른 사람의 키는 없는 것처럼 보인다.
    assert client.get(f"{URL}/{other['id']}").status_code == 404
    assert client.get(f"{URL}/{ObjectId()}").status_code == 404
    assert client.get(f"{URL}/bad").status_code == 422


def test_update(client, db, user):
    key = issue(client, user)
    url = f"{URL}/{key['id']}"
    body = client.patch(url, json={"name": "새 이름"}).json()
    assert body["name"] == "새 이름" and body["scopes"] == ["watchlist:read"]
    body = client.patch(url, json={"scopes": ["stocks:read"]}).json()
    assert body["name"] == "새 이름" and body["scopes"] == ["stocks:read"]
    for bad in ({}, {"name": None}, {"scopes": []}, {"rate_limit": {"per_minute": 1}}):
        assert client.patch(url, json=bad).status_code == 422
    other = issue(client, add_user(db))
    assert client.patch(f"{URL}/{other['id']}", json={"name": "x"}).status_code == 404
    client.delete(url)
    assert client.patch(url, json={"name": "x"}).status_code == 409


def test_revoke(client, db, user):
    key = issue(client, user)
    url = f"{URL}/{key['id']}"
    assert client.delete(url).status_code == 204
    body = client.get(url).json()
    assert body["status"] == "revoked" and body["revoked_at"] is not None
    # 다시 폐기해도 성공하고 폐기 시각은 바뀌지 않는다.
    assert client.delete(url).status_code == 204
    assert client.get(url).json()["revoked_at"] == body["revoked_at"]
    other = issue(client, add_user(db))
    assert client.delete(f"{URL}/{other['id']}").status_code == 404


def test_api_key_auth(client, db):
    owner = add_user(db)
    db.stocks.insert_one({"code": "005930", "name": "삼성전자"})
    client.post(WATCHLIST_URL, json={"code": "005930"}, headers=session(owner))
    key = issue(client, owner)
    headers = {"X-API-Key": key["key"]}

    response = client.get(WATCHLIST_URL, headers=headers)
    assert response.status_code == 200
    assert [s["code"] for s in response.json()] == ["005930"]
    doc = db.api_keys.find_one({"_id": ObjectId(key["id"])})
    assert doc["last_used_at"] is not None and doc["last_used_ip"]

    # 마지막 사용 시각은 몇 분에 한 번만 갱신한다.
    client.get(WATCHLIST_URL, headers=headers)
    again = db.api_keys.find_one({"_id": ObjectId(key["id"])})
    assert again["last_used_at"] == doc["last_used_at"]

    # 키도 로그인도 없으면 목록을 주지 않는다.
    assert client.get(WATCHLIST_URL).status_code == 401

    bad = client.get(WATCHLIST_URL, headers={"X-API-Key": "cs_live_wrong"})
    assert bad.status_code == 401
    assert bad.json() == {"detail": "유효하지 않은 API 키입니다."}

    no_scope = issue(client, owner, scopes=["stocks:read"])
    response = client.get(WATCHLIST_URL, headers={"X-API-Key": no_scope["key"]})
    assert response.status_code == 403


def test_api_key_rejected(client, db):
    owner = add_user(db)
    expired, revoked, disabled = (issue(client, owner) for _ in range(3))
    db.api_keys.update_one(
        {"_id": ObjectId(expired["id"])},
        {"$set": {"expires_at": datetime.now(UTC) - timedelta(seconds=1)}},
    )
    client.delete(f"{URL}/{revoked['id']}", headers=session(owner))
    for key in (expired, revoked):
        response = client.get(WATCHLIST_URL, headers={"X-API-Key": key["key"]})
        assert response.status_code == 401
    db.users.update_one({"_id": owner}, {"$set": {"status": "disabled"}})
    response = client.get(WATCHLIST_URL, headers={"X-API-Key": disabled["key"]})
    assert response.status_code == 401


@pytest.fixture
def admin(client, db):
    admin_id = add_user(db, role="admin")
    client.headers.update({**session(admin_id), "origin": "http://localhost:3000"})
    return admin_id


def test_admin_permissions(client, db):
    assert client.get(ADMIN_URL).status_code == 401
    response = client.get(ADMIN_URL, headers=session(add_user(db)))
    assert response.status_code == 403


def test_admin_list(client, db, admin):
    first, second = add_user(db), add_user(db)
    a = issue(client, first, name="a")
    issue(client, second, name="b")
    issue(client, second, name="c")
    client.post(f"{ADMIN_URL}/{a['id']}/revoke")

    def names(**params):
        response = client.get(ADMIN_URL, params=params)
        assert response.status_code == 200, response.text
        return [item["name"] for item in response.json()["items"]]

    assert names() == ["c", "b", "a"]
    assert names(user_id=str(second)) == ["c", "b"]
    assert names(status="revoked") == ["a"]
    body = client.get(ADMIN_URL, params={"offset": 1, "limit": 1}).json()
    assert body["total"] == 3 and [i["name"] for i in body["items"]] == ["b"]
    assert "key_hash" not in body["items"][0]
    for bad in ({"limit": 101}, {"offset": -1}, {"user_id": "bad"}, {"status": "x"}):
        assert client.get(ADMIN_URL, params=bad).status_code == 422


def test_admin_revoke(client, db, admin):
    key = issue(client, add_user(db))
    url = f"{ADMIN_URL}/{key['id']}/revoke"
    assert (
        client.post(url, headers={"origin": "https://evil.example"}).status_code == 403
    )
    assert client.post(url).status_code == 204
    assert db.api_keys.find_one({"_id": ObjectId(key["id"])})["status"] == "revoked"
    assert client.post(f"{ADMIN_URL}/{ObjectId()}/revoke").status_code == 404


def test_admin_delete_user_removes_keys(client, db, admin):
    user_id = add_user(db)
    issue(client, user_id)
    assert client.delete(f"/api/v1/admin/users/{user_id}").status_code == 204
    assert db.api_keys.count_documents({}) == 0
