from datetime import date
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationInfo,
)

from app.routers.stock_prices.dependencies import MIN_BASE_DATE, check_date_format
from app.routers.stock_prices.schemas import StockPriceCode


def _require_date_text(value: Any) -> Any:
    """JSON에서는 숫자도 올 수 있고 pydantic의 date는 숫자를 받으므로 먼저 거른다."""
    return check_date_format(value if isinstance(value, str) else "")


def _check_range(value: date, info: ValidationInfo) -> date:
    if not MIN_BASE_DATE <= value <= info.context["today"]:
        raise ValueError("범위를 벗어난 날짜입니다.")
    return value


# docstring은 입력 스키마에 들어가 LLM에 보이므로 주석으로 적는다.
# get_price_summary의 인자. 검증할 때 context={"today": KST 오늘}이 필요하다.
class PriceSummaryArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    codes: list[StockPriceCode] = Field(
        min_length=1, max_length=4, description='종목 코드 1~4개. 예: ["005930"]'
    )
    period: Literal["1d", "1w", "1m", "3m", "1y"] = Field(
        description="조회 기간. 1일, 1주, 1개월, 3개월, 1년"
    )
    base_date: (
        Annotated[
            date, BeforeValidator(_require_date_text), AfterValidator(_check_range)
        ]
        | None
    ) = Field(
        default=None,
        description=(
            "기간의 마지막 날 (YYYY-MM-DD, KST). 2000-01-01부터 오늘까지. 생략하면 오늘"
        ),
    )
