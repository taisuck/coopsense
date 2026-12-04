import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from app.core.config import settings
from app.core.exceptions import UnauthorizedError

ALGORITHM = "HS256"


def create_jwt(claims: dict[str, Any], token_type: str, lifetime: timedelta) -> str:
    """용도(type)와 만료 시각을 담아 서명한 JWT를 만든다."""
    now = datetime.now(UTC)
    payload = {**claims, "type": token_type, "iat": now, "exp": now + lifetime}
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=ALGORITHM)


def decode_jwt(token: str, token_type: str) -> dict[str, Any]:
    """서명, 만료, 용도를 확인하고 내용을 돌려준다."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[ALGORITHM],
            options={"require": ["exp", "type"]},
        )
    except jwt.InvalidTokenError as exc:
        raise UnauthorizedError() from exc
    if payload["type"] != token_type:
        raise UnauthorizedError()
    return payload


def create_access_token(user_id: str) -> str:
    return create_jwt(
        {"sub": user_id}, "access", timedelta(minutes=settings.access_token_minutes)
    )


def create_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
