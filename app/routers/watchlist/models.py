from datetime import datetime
from typing import ClassVar

from beanie import Document, PydanticObjectId
from pydantic import Field
from pymongo import ASCENDING, IndexModel

from app.routers.auth.models import utc_now


class WatchlistStock(Document):
    """사용자별 관심 주식. 추가할 때의 종목 이름과 코드를 함께 저장한다."""

    user_id: PydanticObjectId
    name: str | None = None
    code: str | None = None
    created_at: datetime = Field(default_factory=utc_now)

    class Settings:
        name = "watchlist_stocks"
        indexes: ClassVar = [
            IndexModel([("user_id", ASCENDING), ("code", ASCENDING)], unique=True)
        ]
