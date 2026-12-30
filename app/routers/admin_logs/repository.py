import logging
import re
from datetime import date, datetime, time, timedelta
from typing import Any

from beanie import PydanticObjectId
from pymongo.errors import PyMongoError

from app.core.exceptions import ServiceUnavailableError
from app.core.logger import KST
from app.routers.admin_logs.models import LogLevel, ServiceLog

logger = logging.getLogger(__name__)

UNAVAILABLE_MESSAGE = "로그를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요."
SEARCH_FIELDS = (
    "message",
    "logger",
    "exception.type",
    "exception.causes",
    "request.path",
)


class LogRepository:
    """service_logs 컬렉션 접근"""

    async def insert(self, entry: dict[str, Any]) -> None:
        """대기열의 로그 한 건을 저장한다. 오류는 LogStore가 처리한다."""
        await ServiceLog.get_pymongo_collection().insert_one(entry)

    async def list_page(
        self,
        *,
        level: LogLevel | None,
        date_from: date | None,
        date_to: date | None,
        q: str | None,
        before: PydanticObjectId | None,
        limit: int,
    ) -> list[ServiceLog]:
        """최신순(_id 내림차순)으로 limit개까지. 날짜는 한국 날짜이고 date_to도 포함한다."""
        query: dict[str, Any] = {}
        if level:
            query["level"] = level
        if date_from:
            query["occurred_at"] = {"$gte": datetime.combine(date_from, time.min, KST)}
        if date_to:
            end = datetime.combine(date_to + timedelta(days=1), time.min, KST)
            query.setdefault("occurred_at", {})["$lt"] = end
        if before:
            query["_id"] = {"$lt": before}
        if q:
            match = {"$regex": re.escape(q), "$options": "i"}
            query["$or"] = [{field: match} for field in SEARCH_FIELDS]
        try:
            return await ServiceLog.find(query).sort("-_id").limit(limit).to_list()
        except PyMongoError as exc:
            logger.warning("로그 조회 실패: %r", exc)
            raise ServiceUnavailableError(UNAVAILABLE_MESSAGE) from exc
