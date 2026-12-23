from datetime import datetime
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

STOCK_PRICE_CODE_PATTERN = "^[0-9A-Z]{6,9}$"

# 종목 코드(단축코드). 이 형식을 통과한 값만 VictoriaMetrics 쿼리에 넣는다.
StockPriceCode = Annotated[str, StringConstraints(pattern=STOCK_PRICE_CODE_PATTERN)]


class StockPricePeriod(StrEnum):
    """조회 기간"""

    DAY = "1d"
    WEEK = "1w"
    MONTH = "1m"
    THREE_MONTHS = "3m"
    YEAR = "1y"


class LatestStockPrice(BaseModel):
    """관심 종목 하나의 최근 시세. 수집된 시세가 없으면 code 외에는 모두 null"""

    code: str
    price: float | None = Field(description="마지막으로 수집된 현재가 (원)")
    change_rate: float | None = Field(description="전일 대비율 (%)")
    collected_at: datetime | None = Field(description="그 가격을 수집한 시각")


class LatestStockPrices(BaseModel):
    """내 관심 종목의 최근 시세"""

    as_of: datetime | None = Field(description="collected_at 중 가장 늦은 시각")
    delayed: bool = Field(description="수집 지연 여부")
    items: list[LatestStockPrice]


class StockPriceSeries(BaseModel):
    """종목 하나의 기간별 시세. prices는 times와 길이가 같다."""

    code: StockPriceCode
    prices: list[float | None]
    first_at: datetime | None = Field(description="기간 안의 첫 수집 시각")
    last_at: datetime | None = Field(description="기간 안의 마지막 수집 시각")
    high: float | None = Field(description="기간 전체 수집 가격의 최고")
    low: float | None = Field(description="기간 전체 수집 가격의 최저")
    partial: bool = Field(description="자료가 기간보다 짧은지")


class StockPriceHistory(BaseModel):
    """기간별 시세. 모든 종목이 times를 함께 쓴다."""

    period: StockPricePeriod
    times: list[datetime]
    series: list[StockPriceSeries]
