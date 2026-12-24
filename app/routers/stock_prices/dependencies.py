"""시세 조회 인자의 검증. 설계는 docs/stock-prices.md 8장"""

import re
from datetime import date, datetime
from typing import Annotated, Any

from fastapi import Depends, Query
from fastapi.exceptions import RequestValidationError
from pydantic import BeforeValidator

from app.routers.stock_prices.service import get_now

# 잘못된 입력을 막는 하한. 자료가 있는 가장 이른 날짜와는 관계없다.
MIN_BASE_DATE = date(2000, 1, 1)


def _check_date_format(value: Any) -> Any:
    """pydantic의 date는 숫자 타임스탬프와 0시가 붙은 값도 받으므로 먼저 거른다."""
    if isinstance(value, str) and not re.fullmatch("[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("YYYY-MM-DD 형식이어야 합니다.")
    return value


def get_base_date(
    now: Annotated[datetime, Depends(get_now)],
    base_date: Annotated[
        Annotated[date, BeforeValidator(_check_date_format)] | None,
        Query(
            description=(
                "기준일. 이 날짜를 끝으로 하는 기간을 조회한다. "
                "2000-01-01부터 KST 오늘까지의 `YYYY-MM-DD`만 받는다.\n"
                "생략하거나 KST 오늘이면 현재 기준이고 두 결과는 같다.\n"
                "시각이 붙은 값, 숫자 타임스탬프, 빈 값은 422다."
            ),
            examples=["2026-12-16"],
        ),
    ] = None,
) -> date | None:
    """2000-01-01부터 KST 오늘까지의 기준일. 범위 밖이면 다른 형식 오류처럼 422다."""
    if base_date is not None and not MIN_BASE_DATE <= base_date <= now.date():
        raise RequestValidationError(
            [
                {
                    "type": "value_error",
                    "loc": ("query", "base_date"),
                    "msg": f"{MIN_BASE_DATE}부터 오늘까지의 날짜여야 합니다.",
                    "input": base_date.isoformat(),
                }
            ]
        )
    return base_date


BaseDateDep = Annotated[date | None, Depends(get_base_date)]
