import time
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import jwt
import pytest

from app.core.security import create_jwt, hash_token
from app.main import app
from app.routers.auth.google import GoogleClient, GoogleProfile

API = "/api/v1"


class FakeGoogle(GoogleClient):
    profile = GoogleProfile("sub-1", "a@example.com", True, "홍길동", None)

    async def fetch_profile(self, code, nonce, verifier):
        return self.profile


def login(client, profile=None, params=None):
    fake = FakeGoogle()
    if profile:
        fake.profile = profile
    app.dependency_overrides[GoogleClient] = lambda: fake
    location = client.get(f"{API}/auth/google/login", params=params).headers["location"]
    state = parse_qs(urlparse(location).query)["state"][0]
    return client.get(
        f"{API}/auth/google/callback", params={"code": "c", "state": state}
    )


def test_login_me_and_cookie_flags(client, db):
    assert client.get(f"{API}/users/me").status_code == 401
    response = login(client)
    assert response.status_code == 302
    assert response.headers["location"] == "http://localhost:3000"
    for cookie in response.headers.get_list("set-cookie"):
        assert "HttpOnly" in cookie and "Secure" in cookie and "SameSite=lax" in cookie
    body = client.get(f"{API}/users/me").json()
    assert body["email"] == "a@example.com" and body["role"] == "user"
    assert set(body) == {"id", "email", "name", "picture", "role", "status"}
    raw = client.cookies["refresh_token"]
    saved = db.refresh_tokens.find_one()
    assert saved["token_hash"] == hash_token(raw) and raw not in str(saved)
    login(client)
    assert db.users.count_documents({}) == db.identities.count_documents({}) == 1


def test_redirects_to_requested_frontend(client, db):
    assert login(client, params={"app": "manage"}).headers["location"] == (
        "http://localhost:3001"
    )
    assert login(client, params={"app": "web"}).headers["location"] == (
        "http://localhost:3000"
    )


def test_unknown_frontend_is_rejected(client):
    for name in ("evil", "https://evil.example.com"):
        response = client.get(f"{API}/auth/google/login", params={"app": name})
        assert response.status_code == 400
        assert "location" not in response.headers


def test_frontend_cannot_be_changed_on_callback(client, db):
    """콜백 주소에 app을 붙여도 로그인 시작 때 고른 프론트엔드로 간다."""
    app.dependency_overrides[GoogleClient] = lambda: FakeGoogle()
    location = client.get(f"{API}/auth/google/login").headers["location"]
    state = parse_qs(urlparse(location).query)["state"][0]
    response = client.get(
        f"{API}/auth/google/callback",
        params={"code": "c", "state": state, "app": "manage"},
    )
    assert response.headers["location"] == "http://localhost:3000"


def test_callback_rejects_bad_state_and_cancel(client):
    client.get(f"{API}/auth/google/login")
    url = f"{API}/auth/google/callback"
    assert client.get(url, params={"code": "c", "state": "틀림"}).status_code == 400
    assert client.get(url, params={"error": "access_denied"}).status_code == 400


def test_disabled_user(client, db):
    login(client)
    db.users.update_one({}, {"$set": {"status": "disabled"}})
    assert client.get(f"{API}/users/me").status_code == 401
    assert client.post(f"{API}/auth/refresh").status_code == 401
    assert login(client).status_code == 403


@pytest.mark.parametrize(
    ("old_verified", "new_verified", "count"),
    [(True, True, 1), (True, False, 2), (False, True, 2)],
)
def test_merge_only_verified_email(client, db, old_verified, new_verified, count):
    login(client, GoogleProfile("old", "a@example.com", old_verified, None, None))
    response = login(
        client, GoogleProfile("new", "a@example.com", new_verified, None, None)
    )
    assert response.status_code == 302
    assert db.users.count_documents({}) == count


def test_orphan_identity_is_replaced(client, db):
    login(client)
    db.users.delete_many({})
    assert login(client).status_code == 302
    assert db.identities.count_documents({}) == 1


def test_refresh_rotation_and_reuse(client, db):
    login(client)
    old = client.cookies["refresh_token"]
    assert client.post(f"{API}/auth/refresh").status_code == 204
    assert client.cookies["refresh_token"] != old
    client.cookies.clear()
    headers = {"cookie": f"refresh_token={old}"}
    assert client.post(f"{API}/auth/refresh", headers=headers).status_code == 401
    # 재사용이 감지되면 새 토큰도 폐기된다.
    assert db.refresh_tokens.count_documents({"revoked": False}) == 0


def test_expired_refresh(client, db):
    login(client)
    past = datetime.now(UTC) - timedelta(minutes=1)
    db.refresh_tokens.update_one({}, {"$set": {"expires_at": past}})
    assert client.post(f"{API}/auth/refresh").status_code == 401


def test_logout(client, db):
    login(client)
    assert client.post(f"{API}/auth/logout").status_code == 204
    assert "access_token" not in client.cookies
    assert "refresh_token" not in client.cookies
    assert db.refresh_tokens.find_one()["revoked"]
    assert client.post(f"{API}/auth/logout").status_code == 204


def test_wrong_tokens(client):
    good_id = "665f1c2e8a1b2c3d4e5f6a7b"
    tokens = [
        "garbage",
        create_jwt({"sub": good_id}, "oauth", timedelta(minutes=1)),
        create_jwt({"sub": good_id}, "access", timedelta(minutes=-1)),
        create_jwt({"sub": "bad"}, "access", timedelta(minutes=1)),
    ]
    for token in tokens:
        headers = {"cookie": f"access_token={token}"}
        assert client.get(f"{API}/users/me", headers=headers).status_code == 401


def test_google_id_token_checks():
    good = {
        "iss": "https://accounts.google.com",
        "aud": "test-client",
        "exp": time.time() + 60,
        "nonce": "n",
        "sub": "1",
        "email": "A@Example.com",
        "email_verified": True,
    }

    def parse(claims):
        token = jwt.encode(claims, "k" * 32, algorithm="HS256")
        return GoogleClient.parse_id_token(token, "n")

    assert parse(good).email == "a@example.com"
    bad_values = {"iss": "evil", "aud": "other", "exp": time.time() - 1, "nonce": "x"}
    for key, value in bad_values.items():
        with pytest.raises(ValueError):
            parse({**good, key: value})
