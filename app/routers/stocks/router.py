from fastapi import APIRouter, Depends

from app.routers.auth.dependencies import get_current_user
from app.routers.auth.schemas import ErrorResponse
from app.routers.stocks.schemas import StockRead
from app.routers.stocks.service import StockServiceDep

router = APIRouter(
    prefix="/stocks",
    tags=["stocks"],
    dependencies=[Depends(get_current_user)],
    responses={401: {"model": ErrorResponse}},
)


@router.get(
    "",
    operation_id="listStocks",
    summary="주식 목록 조회",
    response_model=list[StockRead],
)
async def list_stocks(service: StockServiceDep) -> list[StockRead]:
    return await service.list_stocks()
