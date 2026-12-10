from typing import Annotated

from beanie import PydanticObjectId
from fastapi import Depends

from app.core.exceptions import ConflictError, NotFoundError
from app.routers.auth.models import User
from app.routers.stocks.repository import StockRepository
from app.routers.stocks.schemas import StockRead
from app.routers.watchlist.models import WatchlistStock
from app.routers.watchlist.repository import WatchlistRepository


class WatchlistService:
    """사용자별 관심 주식 관리"""

    def __init__(
        self,
        watchlist: Annotated[WatchlistRepository, Depends()],
        stocks: Annotated[StockRepository, Depends()],
    ) -> None:
        self.watchlist = watchlist
        self.stocks = stocks

    async def list_stocks(self, user_id: PydanticObjectId) -> list[StockRead]:
        """관심 주식 목록. id는 관심 주식 항목의 ID다."""
        items = await self.watchlist.list_by_user(user_id)
        return [StockRead.model_validate(item) for item in items]

    async def add(self, user: User, code: str) -> None:
        stock = await self.stocks.get_by_code(code)
        if stock is None:
            raise NotFoundError("주식을 찾을 수 없습니다.")
        added = await self.watchlist.insert(
            WatchlistStock(user_id=user.id, name=stock.name, code=stock.code)
        )
        if not added:
            raise ConflictError("이미 관심 주식에 등록된 종목입니다.")

    async def remove(self, user: User, code: str) -> None:
        """본인 목록에서만 지운다. 목록에 없는 코드면 404."""
        assert user.id is not None
        if not await self.watchlist.delete(user.id, code):
            raise NotFoundError("관심 주식에 등록되지 않은 종목입니다.")


WatchlistServiceDep = Annotated[WatchlistService, Depends()]
