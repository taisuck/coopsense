from typing import Annotated

from beanie import PydanticObjectId
from fastapi import Depends

from app.routers.admin_logs.repository import LogRepository
from app.routers.admin_logs.schemas import LogPage, LogRead, LogSearchParams


class AdminLogService:
    """관리자의 로그 조회"""

    def __init__(self, logs: Annotated[LogRepository, Depends()]) -> None:
        self.logs = logs

    async def list_logs(self, params: LogSearchParams) -> LogPage:
        """최신순 한 페이지. limit+1건을 읽어 더 있는지 판단한다."""
        rows = await self.logs.list_page(
            level=params.level,
            date_from=params.date_from,
            date_to=params.date_to,
            q=params.q,
            before=PydanticObjectId(params.before) if params.before else None,
            limit=params.limit + 1,
        )
        has_more = len(rows) > params.limit
        rows = rows[: params.limit]
        return LogPage(
            items=[LogRead.model_validate(row) for row in rows],
            has_more=has_more,
            next_before=str(rows[-1].id) if has_more else None,
        )


AdminLogServiceDep = Annotated[AdminLogService, Depends()]
