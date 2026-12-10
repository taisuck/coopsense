from typing import Annotated

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, status

from app.routers.api_keys.dependencies import optional_api_key_user
from app.routers.auth.dependencies import CurrentUserDep, OptionalUserDep
from app.routers.auth.models import User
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

# stock-agent처럼 X-API-Key로 호출하면 키 주인의 목록을 돌려준다.
ApiKeyUserDep = Annotated[User | None, Depends(optional_api_key_user("watchlist:read"))]


@router.get(
    "/stocks",
    operation_id="listWatchlistStocks",
    summary="관심 주식 목록 조회",
    response_model=list[StockRead],
    responses={403: {"model": ErrorResponse}},
)
async def list_watchlist_stocks(
    key_user: ApiKeyUserDep, user: OptionalUserDep, service: WatchlistServiceDep
) -> list[StockRead]:
    owner = key_user or user
    user_id = owner.id if owner is not None else DEFAULT_WATCHLIST_USER_ID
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
