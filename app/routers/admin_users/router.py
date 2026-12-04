from typing import Annotated, Any

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, Path, Query, status

from app.routers.admin_users.schemas import (
    BulkStatusRequest,
    BulkStatusResult,
    RevokeTokensResult,
    UserDetail,
    UserListResponse,
    UserSearchParams,
    UserStats,
    UserStatusUpdate,
    UserUpdate,
)
from app.routers.admin_users.service import AdminUserServiceDep
from app.routers.auth.dependencies import AdminUserDep, get_admin_user
from app.routers.auth.schemas import ErrorResponse

NOT_FOUND: dict[int | str, dict[str, Any]] = {404: {"model": ErrorResponse}}
CONFLICT: dict[int | str, dict[str, Any]] = {
    **NOT_FOUND,
    409: {"model": ErrorResponse},
}

router = APIRouter(
    prefix="/admin/users",
    tags=["admin-users"],
    dependencies=[Depends(get_admin_user)],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
)

UserIdDep = Annotated[str, Path(pattern="^[a-f0-9]{24}$")]


@router.get(
    "",
    operation_id="adminListUsers",
    summary="회원 목록 조회",
    response_model=UserListResponse,
)
async def list_users(
    params: Annotated[UserSearchParams, Query()], service: AdminUserServiceDep
) -> UserListResponse:
    return await service.list_users(params)


# 고정 경로는 /{user_id}보다 먼저 등록한다.
@router.get(
    "/stats",
    operation_id="adminUserStats",
    summary="회원 통계",
    response_model=UserStats,
)
async def user_stats(service: AdminUserServiceDep) -> UserStats:
    return await service.stats()


@router.post(
    "/bulk-status",
    operation_id="adminBulkUpdateStatus",
    summary="회원 상태 일괄 변경",
    response_model=BulkStatusResult,
)
async def bulk_status(
    data: BulkStatusRequest, admin: AdminUserDep, service: AdminUserServiceDep
) -> BulkStatusResult:
    return await service.bulk_status(admin, data)


@router.get(
    "/{user_id}",
    operation_id="adminGetUser",
    summary="회원 상세 조회",
    response_model=UserDetail,
    responses=NOT_FOUND,
)
async def get_user(user_id: UserIdDep, service: AdminUserServiceDep) -> UserDetail:
    return await service.detail(PydanticObjectId(user_id))


@router.patch(
    "/{user_id}",
    operation_id="adminUpdateUser",
    summary="회원 정보 수정",
    response_model=UserDetail,
    responses=CONFLICT,
)
async def update_user(
    user_id: UserIdDep,
    data: UserUpdate,
    admin: AdminUserDep,
    service: AdminUserServiceDep,
) -> UserDetail:
    return await service.update(admin, PydanticObjectId(user_id), data)


@router.delete(
    "/{user_id}",
    operation_id="adminDeleteUser",
    summary="회원 삭제",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=CONFLICT,
)
async def delete_user(
    user_id: UserIdDep, admin: AdminUserDep, service: AdminUserServiceDep
) -> None:
    await service.delete(admin, PydanticObjectId(user_id))


@router.patch(
    "/{user_id}/status",
    operation_id="adminUpdateUserStatus",
    summary="회원 상태 변경",
    response_model=UserDetail,
    responses=CONFLICT,
)
async def update_status(
    user_id: UserIdDep,
    data: UserStatusUpdate,
    admin: AdminUserDep,
    service: AdminUserServiceDep,
) -> UserDetail:
    return await service.update_status(
        admin, PydanticObjectId(user_id), data.status, data.reason
    )


@router.post(
    "/{user_id}/revoke-tokens",
    operation_id="adminRevokeUserTokens",
    summary="강제 로그아웃",
    response_model=RevokeTokensResult,
    responses=NOT_FOUND,
)
async def revoke_tokens(
    user_id: UserIdDep, service: AdminUserServiceDep
) -> RevokeTokensResult:
    count = await service.revoke_tokens(PydanticObjectId(user_id))
    return RevokeTokensResult(revoked_count=count)
