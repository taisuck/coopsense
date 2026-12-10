from typing import Annotated

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, Path, Query, status

from app.routers.admin_api_keys.schemas import ApiKeyListResponse, ApiKeySearchParams
from app.routers.admin_api_keys.service import AdminApiKeyServiceDep
from app.routers.auth.dependencies import get_admin_user
from app.routers.auth.schemas import ErrorResponse

router = APIRouter(
    prefix="/admin/api-keys",
    tags=["admin-api-keys"],
    dependencies=[Depends(get_admin_user)],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
)

KeyIdDep = Annotated[str, Path(pattern="^[a-f0-9]{24}$")]


@router.get(
    "",
    operation_id="adminListApiKeys",
    summary="전체 API 키 조회",
    response_model=ApiKeyListResponse,
)
async def list_api_keys(
    params: Annotated[ApiKeySearchParams, Query()], service: AdminApiKeyServiceDep
) -> ApiKeyListResponse:
    return await service.list_keys(params)


@router.post(
    "/{key_id}/revoke",
    operation_id="adminRevokeApiKey",
    summary="API 키 강제 폐기",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorResponse}},
)
async def revoke_api_key(key_id: KeyIdDep, service: AdminApiKeyServiceDep) -> None:
    await service.revoke(PydanticObjectId(key_id))
