from datetime import datetime
from typing import Annotated, Self

from beanie import PydanticObjectId
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.routers.api_keys.models import ApiKeyStatus, RateLimit, Scope

KeyName = Annotated[str, Field(min_length=1, max_length=50)]


def check_unique(scopes: list[Scope]) -> None:
    if len(set(scopes)) != len(scopes):
        raise ValueError("권한이 중복되었습니다.")


class ApiKeyRead(BaseModel):
    """API 키 응답. key_hash는 절대 포함하지 않는다."""

    model_config = ConfigDict(from_attributes=True)

    id: PydanticObjectId
    user_id: PydanticObjectId
    name: str
    prefix: str
    scopes: list[Scope]
    status: ApiKeyStatus
    rate_limit: RateLimit
    expires_at: datetime | None = None
    last_used_at: datetime | None = None
    last_used_ip: str | None = None
    created_at: datetime
    revoked_at: datetime | None = None


class ApiKeyCreated(ApiKeyRead):
    """발급 응답. 원문 키는 이 응답에서 한 번만 제공한다."""

    key: str


class ApiKeyCreate(BaseModel):
    name: KeyName
    scopes: Annotated[list[Scope], Field(min_length=1)]
    expires_in_days: Annotated[int, Field(ge=1, le=365)] | None = None

    @model_validator(mode="after")
    def require_unique_scopes(self) -> Self:
        check_unique(self.scopes)
        return self


class ApiKeyUpdate(BaseModel):
    # 생략할 수는 있지만 null은 허용하지 않는다. 기본값은 저장하지 않는다.
    name: KeyName = ""
    scopes: Annotated[list[Scope], Field(min_length=1)] = []

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("변경할 값이 하나 이상 필요합니다.")
        check_unique(self.scopes)
        return self
