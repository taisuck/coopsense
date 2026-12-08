from beanie import PydanticObjectId
from fastapi import APIRouter, status

from app.routers.auth.dependencies import CurrentUserDep, OptionalUserDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.stocks.schemas import StockRead
from app.routers.watchlist.schemas import WatchlistStockCreate
from app.routers.watchlist.service import WatchlistServiceDep

router = APIRouter(
    prefix="/watchlist",
    tags=["watchlist"],
    responses={401: {"model": ErrorResponse}},
)

# 로그인하지 않고 관심 주식 목록을 요청하면 이 사용자의 목록을 돌려준다.
DEFAULT_WATCHLIST_USER_ID = PydanticObjectId("6b13c744939482a011eebcbc")


@router.get(
    "/stocks",
    operation_id="listWatchlistStocks",
    summary="관심 주식 목록 조회",
    response_model=list[StockRead],
)
async def list_watchlist_stocks(
    user: OptionalUserDep, service: WatchlistServiceDep
) -> list[StockRead]:
    user_id = user.id if user is not None else DEFAULT_WATCHLIST_USER_ID
    return await service.list_stocks(user_id)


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
