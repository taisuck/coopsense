from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.routers.admin_logs.schemas import LogPage, LogSearchParams
from app.routers.admin_logs.service import AdminLogServiceDep
from app.routers.auth.dependencies import get_admin_user
from app.routers.auth.schemas import ErrorResponse

router = APIRouter(
    prefix="/admin/logs",
    tags=["admin-logs"],
    dependencies=[Depends(get_admin_user)],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
)


@router.get(
    "",
    operation_id="adminListLogs",
    summary="로그 조회",
    response_model=LogPage,
    responses={503: {"model": ErrorResponse}},
)
async def list_logs(
    params: Annotated[LogSearchParams, Query()], service: AdminLogServiceDep
) -> LogPage:
    return await service.list_logs(params)
