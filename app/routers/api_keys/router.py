from typing import Annotated, Any

from beanie import PydanticObjectId
from fastapi import APIRouter, Path, Query, status

from app.routers.api_keys.models import ApiKeyStatus
from app.routers.api_keys.schemas import (
    ApiKeyCreate,
    ApiKeyCreated,
    ApiKeyRead,
    ApiKeyUpdate,
)
from app.routers.api_keys.service import ApiKeyServiceDep
from app.routers.auth.dependencies import CurrentUserDep
from app.routers.auth.schemas import ErrorResponse

NOT_FOUND: dict[int | str, dict[str, Any]] = {404: {"model": ErrorResponse}}

# 키 관리는 로그인(access_token 쿠키)으로만 한다. API 키로는 키를 관리할 수 없다.
router = APIRouter(
    prefix="/api-keys",
    tags=["api-keys"],
    responses={401: {"model": ErrorResponse}},
)

KeyIdDep = Annotated[str, Path(pattern="^[a-f0-9]{24}$")]


@router.get(
    "",
    operation_id="listApiKeys",
    summary="내 API 키 목록",
    response_model=list[ApiKeyRead],
)
async def list_api_keys(
    user: CurrentUserDep,
    service: ApiKeyServiceDep,
    key_status: Annotated[ApiKeyStatus | None, Query(alias="status")] = None,
) -> list[ApiKeyRead]:
    return await service.list_keys(user, key_status)


@router.post(
    "",
    operation_id="createApiKey",
    summary="API 키 발급",
    description="원문 키(`key`)는 이 응답에서 한 번만 제공한다.",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiKeyCreated,
    responses={409: {"model": ErrorResponse}},
)
async def create_api_key(
    data: ApiKeyCreate, user: CurrentUserDep, service: ApiKeyServiceDep
) -> ApiKeyCreated:
    return await service.create(user, data)


@router.get(
    "/{key_id}",
    operation_id="getApiKey",
    summary="API 키 상세",
    response_model=ApiKeyRead,
    responses=NOT_FOUND,
)
async def get_api_key(
    key_id: KeyIdDep, user: CurrentUserDep, service: ApiKeyServiceDep
) -> ApiKeyRead:
    return await service.detail(user, PydanticObjectId(key_id))


@router.patch(
    "/{key_id}",
    operation_id="updateApiKey",
    summary="API 키 이름, 권한 수정",
    response_model=ApiKeyRead,
    responses={**NOT_FOUND, 409: {"model": ErrorResponse}},
)
async def update_api_key(
    key_id: KeyIdDep,
    data: ApiKeyUpdate,
    user: CurrentUserDep,
    service: ApiKeyServiceDep,
) -> ApiKeyRead:
    return await service.update(user, PydanticObjectId(key_id), data)


@router.delete(
    "/{key_id}",
    operation_id="revokeApiKey",
    summary="API 키 폐기",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=NOT_FOUND,
)
async def revoke_api_key(
    key_id: KeyIdDep, user: CurrentUserDep, service: ApiKeyServiceDep
) -> None:
    await service.revoke(user, PydanticObjectId(key_id))
