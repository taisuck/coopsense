from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from beanie import PydanticObjectId
from fastapi import Depends

from app.core.exceptions import ConflictError, NotFoundError
from app.routers.admin_users.schemas import (
    BulkFailure,
    BulkStatusRequest,
    BulkStatusResult,
    IdentityRead,
    UserDetail,
    UserListResponse,
    UserSearchParams,
    UserStats,
    UserSummary,
    UserUpdate,
)
from app.routers.api_keys.repository import ApiKeyRepository
from app.routers.auth.models import Status, User
from app.routers.auth.repository import (
    IdentityRepository,
    RefreshTokenRepository,
    UserRepository,
)
from app.routers.chat.repository import ChatMessageRepository
from app.routers.chat.service import MqttCredentialService

KST = timezone(timedelta(hours=9))
SELF_MESSAGE = "본인 계정은 변경할 수 없습니다."
NOT_FOUND_MESSAGE = "사용자를 찾을 수 없습니다."


class AdminUserService:
    """관리자의 회원 관리"""

    def __init__(
        self,
        users: Annotated[UserRepository, Depends()],
        identities: Annotated[IdentityRepository, Depends()],
        tokens: Annotated[RefreshTokenRepository, Depends()],
        api_keys: Annotated[ApiKeyRepository, Depends()],
        chat_messages: Annotated[ChatMessageRepository, Depends()],
        mqtt: Annotated[MqttCredentialService, Depends()],
    ) -> None:
        self.users = users
        self.identities = identities
        self.tokens = tokens
        self.api_keys = api_keys
        self.chat_messages = chat_messages
        self.mqtt = mqtt

    async def list_users(self, params: UserSearchParams) -> UserListResponse:
        rows, total = await self.users.search(**params.model_dump())
        items = [
            UserSummary.model_validate(
                {
                    **row,
                    "id": row["_id"],
                    "providers": sorted({i["provider"] for i in row["identities"]}),
                }
            )
            for row in rows
        ]
        return UserListResponse(
            items=items, total=total, offset=params.offset, limit=params.limit
        )

    async def stats(self) -> UserStats:
        today = datetime.now(KST).replace(hour=0, minute=0, second=0, microsecond=0)
        return UserStats(
            total=await self.users.count(),
            active=await self.users.count(status="active"),
            disabled=await self.users.count(status="disabled"),
            admin_count=await self.users.count(role="admin"),
            new_today=await self.users.count_created_since(today),
            # 오늘을 포함한 7일
            new_last_7_days=await self.users.count_created_since(
                today - timedelta(days=6)
            ),
            by_provider=await self.identities.count_by_provider(),
        )

    async def detail(self, user_id: PydanticObjectId) -> UserDetail:
        user = await self._get(user_id)
        identities = await self.identities.list_by_user(user_id)
        return UserDetail.model_validate(
            {
                **user.model_dump(),
                "id": user.id,
                "providers": sorted({identity.provider for identity in identities}),
                "identities": [IdentityRead.model_validate(i) for i in identities],
                "active_session_count": await self.tokens.count_active(user_id),
            }
        )

    async def update(
        self, admin: User, user_id: PydanticObjectId, data: UserUpdate
    ) -> UserDetail:
        user = await self._get(user_id)
        fields: dict[str, Any] = data.model_dump(exclude_unset=True)
        role = fields.pop("role", user.role)
        if role != user.role:
            if user_id == admin.id:
                raise ConflictError("본인의 권한은 변경할 수 없습니다.")
            if role == "user":
                await self._demote(user_id)
            else:
                fields["role"] = role
        if fields:
            await self.users.set_fields([user_id], fields)
        return await self.detail(user_id)

    async def update_status(
        self,
        admin: User,
        user_id: PydanticObjectId,
        status: Status,
        reason: str | None,
    ) -> UserDetail:
        await self._get(user_id)
        if user_id == admin.id and status == "disabled":
            raise ConflictError("본인 계정은 비활성화할 수 없습니다.")
        await self._set_status([user_id], status, reason)
        return await self.detail(user_id)

    async def bulk_status(
        self, admin: User, data: BulkStatusRequest
    ) -> BulkStatusResult:
        ids = [PydanticObjectId(user_id) for user_id in data.user_ids]
        existing = {user.id for user in await self.users.get_many(ids)}
        targets: list[PydanticObjectId] = []
        failed: list[BulkFailure] = []
        for user_id in ids:
            if user_id == admin.id:
                failed.append(BulkFailure(user_id=str(user_id), reason=SELF_MESSAGE))
            elif user_id not in existing:
                failed.append(
                    BulkFailure(user_id=str(user_id), reason=NOT_FOUND_MESSAGE)
                )
            else:
                targets.append(user_id)
        if targets:
            await self._set_status(targets, data.status, data.reason)
        return BulkStatusResult(updated=[str(i) for i in targets], failed=failed)

    async def revoke_tokens(self, user_id: PydanticObjectId) -> int:
        await self._get(user_id)
        return await self.tokens.revoke_by_users([user_id])

    async def delete(self, admin: User, user_id: PydanticObjectId) -> None:
        user = await self._get(user_id)
        if user_id == admin.id:
            raise ConflictError("본인 계정은 삭제할 수 없습니다.")
        if user.role == "admin":
            await self._demote(user_id)
        # 중간에 실패해도 다시 삭제할 수 있도록 회원 문서를 마지막에 지운다.
        await self.tokens.delete_by_user(user_id)
        await self.api_keys.delete_by_user(user_id)
        await self.chat_messages.delete_by_user(user_id)
        # 브라우저용 MQTT 계정과 역할. 브로커 오류는 로그만 남기고 삭제를 막지 않는다.
        await self.mqtt.remove_users([user_id], delete_roles=True)
        await self.identities.delete_by_user(user_id)
        await self.users.delete(user_id)

    async def _get(self, user_id: PydanticObjectId) -> User:
        user = await self.users.get(user_id)
        if user is None:
            raise NotFoundError(NOT_FOUND_MESSAGE)
        return user

    async def _demote(self, user_id: PydanticObjectId) -> None:
        """관리자를 일반 회원으로 바꾼다. 활성 관리자가 남지 않으면 되돌린다.

        먼저 바꾸고 세어야 두 관리자가 동시에 서로를 강등해도 관리자가 남는다.
        """
        await self.users.set_fields([user_id], {"role": "user"})
        if await self.users.count(role="admin", status="active") == 0:
            await self.users.set_fields([user_id], {"role": "admin"})
            raise ConflictError("마지막 관리자는 변경할 수 없습니다.")

    async def _set_status(
        self, user_ids: list[PydanticObjectId], status: Status, reason: str | None
    ) -> None:
        disabled = status == "disabled"
        await self.users.set_fields(
            user_ids,
            {"status": status, "disabled_reason": reason if disabled else None},
        )
        if disabled:
            await self.tokens.revoke_by_users(user_ids)
            # 이미 받은 MQTT 비밀번호로도 접속할 수 없게 계정을 지운다.
            # 대상 전원을 관리 명령 한 번으로 지운다 (브로커 장애 때 사용자마다 기다리지 않게).
            await self.mqtt.remove_users(user_ids)


AdminUserServiceDep = Annotated[AdminUserService, Depends()]
