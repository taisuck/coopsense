from typing import Annotated

from beanie import PydanticObjectId
from fastapi import Depends

from app.core.exceptions import NotFoundError
from app.routers.admin_api_keys.schemas import ApiKeyListResponse, ApiKeySearchParams
from app.routers.api_keys.repository import ApiKeyRepository
from app.routers.api_keys.schemas import ApiKeyRead
from app.routers.api_keys.service import NOT_FOUND_MESSAGE


class AdminApiKeyService:
    """관리자의 API 키 조회와 강제 폐기"""

    def __init__(self, keys: Annotated[ApiKeyRepository, Depends()]) -> None:
        self.keys = keys

    async def list_keys(self, params: ApiKeySearchParams) -> ApiKeyListResponse:
        items, total = await self.keys.search(
            user_id=PydanticObjectId(params.user_id) if params.user_id else None,
            status=params.status,
            offset=params.offset,
            limit=params.limit,
        )
        return ApiKeyListResponse(
            items=[ApiKeyRead.model_validate(key) for key in items],
            total=total,
            offset=params.offset,
            limit=params.limit,
        )

    async def revoke(self, key_id: PydanticObjectId) -> None:
        if await self.keys.get(key_id) is None:
            raise NotFoundError(NOT_FOUND_MESSAGE)
        await self.keys.revoke(key_id)


AdminApiKeyServiceDep = Annotated[AdminApiKeyService, Depends()]
