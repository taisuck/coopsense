from datetime import UTC, datetime
from typing import ClassVar, Literal

from beanie import Document, PydanticObjectId
from pydantic import Field
from pymongo import ASCENDING, IndexModel

Role = Literal["user", "admin"]
Status = Literal["active", "disabled"]
Provider = Literal["google", "kakao", "naver", "apple"]


def utc_now() -> datetime:
    return datetime.now(UTC)


class User(Document):
    """서비스 사용자"""

    email: str | None = None
    email_verified: bool = False
    name: str | None = None
    picture: str | None = None
    role: Role = "user"
    status: Status = "active"
    disabled_reason: str | None = None
    schema_version: int = 1
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)
    last_login_at: datetime | None = None

    class Settings:
        name = "users"
        indexes: ClassVar = [
            IndexModel(
                [("email", ASCENDING)],
                unique=True,
                partialFilterExpression={"email": {"$type": "string"}},
            )
        ]


class Identity(Document):
    """사용자와 소셜 계정의 연결"""

    user_id: PydanticObjectId
    provider: Provider
    provider_user_id: str
    email: str | None = None
    created_at: datetime = Field(default_factory=utc_now)
    last_login_at: datetime | None = None

    class Settings:
        name = "identities"
        indexes: ClassVar = [
            IndexModel(
                [("provider", ASCENDING), ("provider_user_id", ASCENDING)], unique=True
            ),
            IndexModel([("user_id", ASCENDING)]),
        ]


class RefreshToken(Document):
    """로그인 유지용 토큰. 원문은 저장하지 않는다."""

    user_id: PydanticObjectId
    token_hash: str
    expires_at: datetime
    revoked: bool = False
    user_agent: str | None = None
    created_at: datetime = Field(default_factory=utc_now)

    class Settings:
        name = "refresh_tokens"
        indexes: ClassVar = [
            IndexModel([("token_hash", ASCENDING)], unique=True),
            IndexModel([("expires_at", ASCENDING)], expireAfterSeconds=0),
            IndexModel([("user_id", ASCENDING)]),
        ]
