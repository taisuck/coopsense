from datetime import datetime
from typing import ClassVar, Literal

from beanie import Document, PydanticObjectId
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel

from app.routers.auth.models import utc_now

ApiKeyStatus = Literal["active", "revoked"]
# 추측한 권한 목록이다. 실제 기능이 정해지면 고친다.
Scope = Literal["stocks:read", "watchlist:read", "feed:read", "feed:write", "agent:use"]


class RateLimit(BaseModel):
    """호출 제한. 사용자는 바꿀 수 없다."""

    per_minute: int = Field(default=60, ge=1)


class ApiKey(Document):
    """외부 프로그램용 API 키. 원문은 저장하지 않고 SHA-256 해시만 저장한다."""

    user_id: PydanticObjectId
    name: str
    prefix: str
    key_hash: str
    scopes: list[Scope]
    status: ApiKeyStatus = "active"
    rate_limit: RateLimit = Field(default_factory=RateLimit)
    expires_at: datetime | None = None
    last_used_at: datetime | None = None
    last_used_ip: str | None = None
    created_at: datetime = Field(default_factory=utc_now)
    revoked_at: datetime | None = None

    class Settings:
        name = "api_keys"
        indexes: ClassVar = [
            IndexModel([("key_hash", ASCENDING)], unique=True),
            IndexModel([("user_id", ASCENDING), ("status", ASCENDING)]),
            # 만료 키는 이력을 남기기 위해 TTL로 지우지 않는다.
            IndexModel([("expires_at", ASCENDING)]),
        ]
