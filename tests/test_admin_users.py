import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from bson import ObjectId

from app.core.exceptions import ConflictError
from app.core.security import create_access_token
from app.routers.admin_users.service import AdminUserService

URL = "/api/v1/admin/users"


def add_user(db, **fields):
    now = datetime.now(UTC)
    doc = {
        "_id": ObjectId(),
        "email": None,
        "email_verified": False,
        "name": None,
        "role": "user",
        "status": "active",
        "schema_version": 1,
        "created_at": now,
        "updated_at": now,
        **fields,
    }
    db.users.insert_one(doc)
    return doc["_id"]


def add_identity(db, user_id, provider="google"):
    db.identities.insert_one(
        {
            "user_id": user_id,
            "provider": provider,
            "provider_user_id": str(ObjectId()),
            "created_at": datetime.now(UTC),
        }
    )


def add_token(db, user_id, revoked=False, days=1):
    db.refresh_tokens.insert_one(
        {
            "user_id": user_id,
            "token_hash": str(ObjectId()),
            "revoked": revoked,
            "expires_at": datetime.now(UTC) + timedelta(days=days),
        }
    )


@pytest.fixture
def admin(client, db):
    user_id = add_user(db, role="admin", name="관리자", email="admin@example.com")
    client.headers.update(
        {
            "cookie": f"access_token={create_access_token(str(user_id))}",
            "origin": "http://localhost:3000",
        }
    )
    return user_id


def test_permissions(client, db):
    assert client.get(URL).status_code == 401
    assert client.post(f"{URL}/bulk-status", json={}).status_code == 401
    token = create_access_token(str(add_user(db)))
    response = client.get(URL, headers={"cookie": f"access_token={token}"})
    assert response.status_code == 403
    assert response.json() == {"detail": "관리자 권한이 필요합니다."}


@pytest.mark.parametrize("origin", ["https://evil.example", None])
def test_csrf(client, db, admin, origin):
    del client.headers["origin"]
    headers = {"origin": origin} if origin else {}
    url = f"{URL}/{add_user(db)}"
    assert client.delete(url, headers=headers).status_code == 403
    assert client.get(url, headers=headers).status_code == 200


def test_list(client, db, admin):
    old = datetime(2020, 1, 1, tzinfo=UTC)
    first = add_user(db, name="a.b", email="x@example.com", created_at=old)
    add_user(db, name="aXb", status="disabled", email_verified=True)
    add_identity(db, first, "kakao")
    add_identity(db, first, "google")

    def names(**params):
        response = client.get(URL, params=params)
        assert response.status_code == 200, response.text
        return [item["name"] for item in response.json()["items"]]

    assert names(q="A.B") == ["a.b"]
    assert names(q="X@EXAMPLE") == ["a.b"]
    assert names(status="disabled") == ["aXb"]
    assert names(role="admin") == ["관리자"]
    assert names(provider="kakao") == ["a.b"]
    assert names(email_verified=True) == ["aXb"]
    assert names(created_to="2020-01-01T00:00:00Z") == []
    assert names(
        created_from="2020-01-01T00:00:00Z", created_to="2020-01-02T00:00:00Z"
    ) == ["a.b"]
    assert names(sort="created_at")[0] == "a.b"
    body = client.get(URL, params={"offset": 1, "limit": 1}).json()
    assert body["total"] == 3 and len(body["items"]) == 1
    item = client.get(URL, params={"q": "a.b"}).json()["items"][0]
    assert item["providers"] == ["google", "kakao"] and item["id"] == str(first)
    assert "schema_version" not in item and "identities" not in item
    for bad in ({"limit": 101}, {"offset": -1}, {"sort": "role"}, {"q": "a" * 101}):
        assert client.get(URL, params=bad).status_code == 422


def test_stats(client, db, admin):
    add_identity(db, admin)
    add_user(db, status="disabled", created_at=datetime.now(UTC) - timedelta(days=30))
    assert client.get(f"{URL}/stats").json() == {
        "total": 2,
        "active": 1,
        "disabled": 1,
        "admin_count": 1,
        "new_today": 1,
        "new_last_7_days": 1,
        "by_provider": {"google": 1},
    }


def test_detail(client, db, admin):
    user = add_user(db)
    add_identity(db, user)
    add_token(db, user)
    add_token(db, user, revoked=True)
    add_token(db, user, days=-1)
    body = client.get(f"{URL}/{user}").json()
    assert body["active_session_count"] == 1
    assert body["providers"] == ["google"] and len(body["identities"]) == 1
    assert client.get(f"{URL}/{ObjectId()}").status_code == 404
    assert client.get(f"{URL}/bad").status_code == 422


def test_update(client, db, admin):
    user = add_user(db, name="이전")
    url = f"{URL}/{user}"
    body = client.patch(url, json={"name": "이후"}).json()
    assert body["name"] == "이후" and body["role"] == "user"
    assert client.patch(url, json={"role": "admin"}).json()["role"] == "admin"
    assert client.patch(url, json={"role": "user"}).json()["role"] == "user"
    assert client.patch(url, json={"role": "user"}).json()["name"] == "이후"
    for bad in ({}, {"name": ""}, {"name": None}, {"name": "a" * 51}, {"role": "x"}):
        assert client.patch(url, json=bad).status_code == 422
    assert client.patch(f"{URL}/{admin}", json={"role": "user"}).status_code == 409
    assert client.patch(f"{URL}/{admin}", json={"name": "나"}).status_code == 200


def test_last_admin_is_restored():
    """관리자가 남지 않는 강등은 거부되고 권한이 되돌아온다."""

    class Users:
        role = "admin"

        async def set_fields(self, ids, fields):
            self.role = fields["role"]

        async def count(self, **conditions):
            return 0

    users = Users()
    with pytest.raises(ConflictError):
        asyncio.run(
            AdminUserService(users, None, None, None, None, None)._demote(ObjectId())
        )
    assert users.role == "admin"


def test_status(client, db, admin):
    user = add_user(db)
    add_token(db, user)
    url = f"{URL}/{user}/status"
    body = client.patch(url, json={"status": "disabled", "reason": "사유"}).json()
    assert body["status"] == "disabled" and body["disabled_reason"] == "사유"
    assert body["active_session_count"] == 0
    body = client.patch(url, json={"status": "active"}).json()
    assert body["status"] == "active" and body["disabled_reason"] is None
    response = client.patch(f"{URL}/{admin}/status", json={"status": "disabled"})
    assert response.status_code == 409


def test_bulk(client, db, admin):
    user, missing = add_user(db), ObjectId()
    add_token(db, user)
    data = {"user_ids": [str(user), str(admin), str(missing)], "status": "disabled"}
    body = client.post(f"{URL}/bulk-status", json=data).json()
    assert body["updated"] == [str(user)]
    assert [f["user_id"] for f in body["failed"]] == [str(admin), str(missing)]
    assert db.refresh_tokens.count_documents({"revoked": False}) == 0
    assert db.users.find_one({"_id": admin})["status"] == "active"
    for ids in ([], [str(user)] * 2, ["bad"]):
        response = client.post(f"{URL}/bulk-status", json={**data, "user_ids": ids})
        assert response.status_code == 422


def test_revoke(client, db, admin):
    user = add_user(db)
    add_token(db, user)
    add_token(db, user, revoked=True)
    response = client.post(f"{URL}/{user}/revoke-tokens")
    assert response.json() == {"revoked_count": 1}
    assert client.post(f"{URL}/{ObjectId()}/revoke-tokens").status_code == 404


def test_delete(client, db, admin):
    user, other = add_user(db, role="admin"), add_user(db)
    for owner in (user, other):
        add_identity(db, owner)
        add_token(db, owner)
    assert client.delete(f"{URL}/{user}").status_code == 204
    assert client.delete(f"{URL}/{user}").status_code == 404
    assert client.delete(f"{URL}/{admin}").status_code == 409
    assert db.identities.count_documents({}) == 1
    assert db.refresh_tokens.count_documents({}) == 1
