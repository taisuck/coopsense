from typing import Annotated

from fastapi import APIRouter, Query

from app.routers.auth.dependencies import CurrentUserDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.stock_prices.dependencies import BaseDateDep
from app.routers.stock_prices.schemas import (
    LatestStockPrices,
    StockPriceCode,
    StockPriceHistory,
    StockPricePeriod,
)
from app.routers.stock_prices.service import StockPriceServiceDep

router = APIRouter(
    prefix="/stock-prices",
    tags=["stock-prices"],
    responses={401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)


@router.get(
    "/latest",
    operation_id="getLatestStockPrices",
    summary="내 관심 종목의 최근 시세",
    response_model=LatestStockPrices,
)
async def get_latest_stock_prices(
    user: CurrentUserDep, service: StockPriceServiceDep
) -> LatestStockPrices:
    return await service.latest(user)


@router.get(
    "/history",
    operation_id="getStockPriceHistory",
    summary="기간별 시세",
    response_model=StockPriceHistory,
    responses={404: {"model": ErrorResponse}},
)
async def get_stock_price_history(
    # 401이 base_date의 422보다 먼저 나오도록 user를 맨 앞에 둔다.
    user: CurrentUserDep,
    service: StockPriceServiceDep,
    codes: Annotated[
        list[StockPriceCode],
        Query(min_length=1, max_length=4, description="종목 코드 1~4개"),
    ],
    period: Annotated[StockPricePeriod, Query(description="조회 기간")],
    base_date: BaseDateDep,
) -> StockPriceHistory:
    return await service.history(user, codes, period, base_date)
