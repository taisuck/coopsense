from typing import Annotated

from fastapi import Depends

from app.routers.stocks.repository import StockRepository
from app.routers.stocks.schemas import StockRead


class StockService:
    """주식 종목 조회"""

    def __init__(self, stocks: Annotated[StockRepository, Depends()]) -> None:
        self.stocks = stocks

    async def list_stocks(self) -> list[StockRead]:
        return [StockRead.model_validate(s) for s in await self.stocks.list_all()]


StockServiceDep = Annotated[StockService, Depends()]
