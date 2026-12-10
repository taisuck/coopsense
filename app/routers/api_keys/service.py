import secrets
from datetime import timedelta
from typing import Annotated, Any

from beanie import PydanticObjectId
from fastapi import Depends

from app.core.exceptions import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UnauthorizedError,
)
from app.core.security import hash_token
from app.routers.api_keys.models import ApiKey, ApiKeyStatus, Scope
from app.routers.api_keys.repository import ApiKeyRepository
from app.routers.api_keys.schemas import (
    ApiKeyCreate,
    ApiKeyCreated,
    ApiKeyRead,
    ApiKeyUpdate,
)
from app.routers.auth.models import User, utc_now
from app.routers.auth.repository import UserRepository

KEY_PREFIX = "cs_live_"
# 목록에서 키를 구분할 수 있도록 보여 주는 앞부분 길이 (예: cs_live_a1b2)
PREFIX_LENGTH = len(KEY_PREFIX) + 4
# 한 사용자가 동시에 가질 수 있는 활성 키 수
MAX_ACTIVE_KEYS = 20
# 마지막 사용 시각은 이 간격보다 자주 기록하지 않는다.
TOUCH_INTERVAL = timedelta(minutes=5)
NOT_FOUND_MESSAGE = "API 키를 찾을 수 없습니다."
INVALID_KEY_MESSAGE = "유효하지 않은 API 키입니다."


def generate_key() -> str:
    """접두사와 32바이트 난수로 원문 키를 만든다."""
    return KEY_PREFIX + secrets.token_urlsafe(32)


class ApiKeyService:
    """사용자의 API 키 발급, 조회, 수정, 폐기와 키 검증"""

    def __init__(
        self,
        keys: Annotated[ApiKeyRepository, Depends()],
        users: Annotated[UserRepository, Depends()],
    ) -> None:
        self.keys = keys
        self.users = users

    async def create(self, user: User, data: ApiKeyCreate) -> ApiKeyCreated:
        assert user.id is not None
        if await self.keys.count_active(user.id) >= MAX_ACTIVE_KEYS:
            raise ConflictError(
                f"활성 API 키는 최대 {MAX_ACTIVE_KEYS}개까지 발급할 수 있습니다."
            )
        raw = generate_key()
        now = utc_now()
        key = await self.keys.insert(
            ApiKey(
                user_id=user.id,
                name=data.name,
                prefix=raw[:PREFIX_LENGTH],
                key_hash=hash_token(raw),
                scopes=data.scopes,
                expires_at=(
                    now + timedelta(days=data.expires_in_days)
                    if data.expires_in_days
                    else None
                ),
                created_at=now,
            )
        )
        return ApiKeyCreated.model_validate({**key.model_dump(), "key": raw})

    async def list_keys(
        self, user: User, status: ApiKeyStatus | None
    ) -> list[ApiKeyRead]:
        assert user.id is not None
        keys = await self.keys.list_by_user(user.id, status)
        return [ApiKeyRead.model_validate(key) for key in keys]

    async def detail(self, user: User, key_id: PydanticObjectId) -> ApiKeyRead:
        return ApiKeyRead.model_validate(await self._get_own(user, key_id))

    async def update(
        self, user: User, key_id: PydanticObjectId, data: ApiKeyUpdate
    ) -> ApiKeyRead:
        key = await self._get_own(user, key_id)
        if key.status != "active":
            raise ConflictError("폐기된 API 키는 수정할 수 없습니다.")
        fields: dict[str, Any] = data.model_dump(exclude_unset=True)
        await self.keys.set_fields(key_id, fields)
        return await self.detail(user, key_id)

    async def revoke(self, user: User, key_id: PydanticObjectId) -> None:
        """키를 폐기한다. 이미 폐기된 키도 성공으로 처리한다."""
        await self._get_own(user, key_id)
        await self.keys.revoke(key_id)

    async def authenticate(
        self, raw: str, scope: Scope | None, ip: str | None
    ) -> tuple[User, ApiKey]:
        """X-API-Key 값을 확인하고 키 주인과 키를 돌려준다."""
        key = await self.keys.get_by_hash(hash_token(raw))
        now = utc_now()
        if (
            key is None
            or key.status != "active"
            or (key.expires_at is not None and key.expires_at <= now)
        ):
            raise UnauthorizedError(INVALID_KEY_MESSAGE)
        user = await self.users.get(key.user_id)
        if user is None or user.status != "active":
            raise UnauthorizedError(INVALID_KEY_MESSAGE)
        if scope is not None and scope not in key.scopes:
            raise ForbiddenError(f"API 키에 {scope} 권한이 없습니다.")
        assert key.id is not None
        await self.keys.touch_used(key.id, now, ip, now - TOUCH_INTERVAL)
        return user, key

    async def _get_own(self, user: User, key_id: PydanticObjectId) -> ApiKey:
        """본인 키만 돌려준다. 다른 사람의 키는 있는지조차 알리지 않는다."""
        key = await self.keys.get(key_id)
        if key is None or key.user_id != user.id:
            raise NotFoundError(NOT_FOUND_MESSAGE)
        return key


ApiKeyServiceDep = Annotated[ApiKeyService, Depends()]
