from fastapi import APIRouter, status

from app.routers.auth.dependencies import CurrentUserDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.stocks.schemas import StockRead
from app.routers.watchlist.schemas import WatchlistStockCreate
from app.routers.watchlist.service import WatchlistServiceDep

router = APIRouter(
    prefix="/watchlist",
    tags=["watchlist"],
    responses={401: {"model": ErrorResponse}},
)


@router.get(
    "/stocks",
    operation_id="listWatchlistStocks",
    summary="관심 주식 목록 조회",
    response_model=list[StockRead],
)
async def list_watchlist_stocks(
    user: CurrentUserDep, service: WatchlistServiceDep
) -> list[StockRead]:
    return await service.list_stocks(user)


@router.post(
    "/stocks",
    operation_id="addWatchlistStock",
    summary="관심 주식 추가",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
async def add_watchlist_stock(
    data: WatchlistStockCreate, user: CurrentUserDep, service: WatchlistServiceDep
) -> None:
    await service.add(user, data.code)
