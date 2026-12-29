"""채팅 워커가 자기 API의 MCP에 접속할 때 쓰는 1회용 인증 값. 설계는 docs/mcp.md 11장

API가 단일 프로세스이므로 메모리에만 둔다. 값은 로그와 예외에 넣지 않는다.
"""

import ipaddress
import re
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from time import monotonic

from beanie import PydanticObjectId
from fastapi import Request

from app.core.config import settings
from app.core.security import hash_token

INTERNAL_HEADER = "X-Coopsense-Internal"
LIFETIME_SECONDS = 15
# 하나라도 있으면 프록시를 거친 외부 요청으로 본다.
PROXY_HEADERS = (
    "X-Forwarded-For",
    "X-Forwarded-Proto",
    "X-Forwarded-Host",
    "X-Real-IP",
    "Forwarded",
    "Via",
)
INTERNAL_URL = re.compile(
    r"(?i:http://(?:127\.0\.0\.1|localhost))(?::([0-9]{1,5}))?/api/v1/mcp/?"
)

# 값의 해시 -> (사용자 ID, 만료 시각)
_tokens: dict[str, tuple[PydanticObjectId, float]] = {}


def available() -> bool:
    """시세 답변이 켜져 있고 접속할 주소가 자기 자신인지. 아니면 내부 인증도 꺼진다."""
    if not settings.chat_stock_enabled:
        return False
    match = INTERNAL_URL.fullmatch(settings.mcp_internal_url)
    return match is not None and 0 < int(match[1] or 80) <= 65535


@contextmanager
def issue(user_id: PydanticObjectId) -> Iterator[str]:
    """사용자 한 명을 나타내는 값을 만든다. 쓰지 않았어도 블록을 나가면 지운다."""
    token = secrets.token_urlsafe(32)
    key = hash_token(token)
    _tokens[key] = (user_id, monotonic() + LIFETIME_SECONDS)
    try:
        yield token
    finally:
        _tokens.pop(key, None)


def consume(token: str) -> PydanticObjectId | None:
    """값을 지우고 사용자 ID를 돌려준다. 없거나 만료된 값이면 None."""
    user_id, expires_at = _tokens.pop(hash_token(token), (None, 0.0))
    return user_id if monotonic() < expires_at else None


def is_from_self(request: Request) -> bool:
    """프록시를 거치지 않고 루프백으로 온 요청인지"""
    if request.client is None or any(name in request.headers for name in PROXY_HEADERS):
        return False
    try:
        return ipaddress.ip_address(request.client.host).is_loopback
    except ValueError:
        return False
