from datetime import datetime
from typing import Annotated, Literal, Self

from beanie import PydanticObjectId
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.routers.auth.models import Provider, Role, Status

ObjectIdStr = Annotated[str, Field(pattern="^[a-f0-9]{24}$")]
Reason = Annotated[str, Field(max_length=200)]


class UserSearchParams(BaseModel):
    q: Annotated[str, Field(max_length=100)] | None = None
    status: Status | None = None
    role: Role | None = None
    provider: Provider | None = None
    email_verified: bool | None = None
    created_from: AwareDatetime | None = None
    created_to: AwareDatetime | None = None
    sort: Literal[
        "created_at",
        "-created_at",
        "last_login_at",
        "-last_login_at",
        "name",
        "-name",
        "email",
        "-email",
    ] = "-created_at"
    offset: Annotated[int, Field(ge=0)] = 0
    limit: Annotated[int, Field(ge=1, le=100)] = 20


class UserSummary(BaseModel):
    id: PydanticObjectId
    email: str | None = None
    email_verified: bool
    name: str | None = None
    picture: str | None = None
    role: Role
    status: Status
    providers: list[Provider] = []
    created_at: datetime
    last_login_at: datetime | None = None


class IdentityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: PydanticObjectId
    provider: Provider
    provider_user_id: str
    email: str | None = None
    created_at: datetime
    last_login_at: datetime | None = None


class UserDetail(UserSummary):
    identities: list[IdentityRead]
    active_session_count: int
    disabled_reason: str | None = None
    updated_at: datetime


class UserListResponse(BaseModel):
    items: list[UserSummary]
    total: int
    offset: int
    limit: int


class UserUpdate(BaseModel):
    # 생략할 수는 있지만 null은 허용하지 않는다. 기본값은 저장하지 않는다.
    name: Annotated[str, Field(min_length=1, max_length=50)] = ""
    role: Role = "user"

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("변경할 값이 하나 이상 필요합니다.")
        return self


class UserStatusUpdate(BaseModel):
    status: Status
    reason: Reason | None = None


class BulkStatusRequest(UserStatusUpdate):
    user_ids: Annotated[list[ObjectIdStr], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def require_unique_ids(self) -> Self:
        if len(set(self.user_ids)) != len(self.user_ids):
            raise ValueError("회원 ID가 중복되었습니다.")
        return self


class BulkFailure(BaseModel):
    user_id: str
    reason: str


class BulkStatusResult(BaseModel):
    updated: list[str]
    failed: list[BulkFailure]


class RevokeTokensResult(BaseModel):
    revoked_count: int


class UserStats(BaseModel):
    total: int
    active: int
    disabled: int
    admin_count: int
    new_today: int
    new_last_7_days: int
    by_provider: dict[str, int] = {}
