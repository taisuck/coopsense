"""MCP 도구 2개의 처리와 응답 만들기. 설계는 docs/mcp.md"""

import json
import logging
import unicodedata
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from time import perf_counter
from typing import Any

from pydantic import ValidationError

from app.core.exceptions import NotFoundError, ServiceUnavailableError
from app.routers.api_keys.models import ApiKey
from app.routers.auth.models import User
from app.routers.mcp import rate_limit
from app.routers.mcp.schemas import PriceSummaryArgs
from app.routers.stock_prices.repository import StockPriceRepository, build_client
from app.routers.stock_prices.schemas import StockPricePeriod
from app.routers.stock_prices.service import StockPriceService, get_now
from app.routers.stock_prices.summary import Bucket, PeriodSummary, Summary
from app.routers.watchlist.repository import WatchlistRepository

logger = logging.getLogger(__name__)

WATCHLIST_PRICES = "get_watchlist_prices"
PRICE_SUMMARY = "get_price_summary"
TOOL_NAMES = (WATCHLIST_PRICES, PRICE_SUMMARY)

INTERNAL_ERROR_MESSAGE = "조회하는 중 오류가 발생했습니다. 잠시 뒤 다시 시도하세요."
UNAVAILABLE_MESSAGE = (
    "시세 서버에 일시적인 문제가 있어 조회하지 못했습니다. "
    "종목이나 인자의 문제가 아닙니다. 잠시 뒤 다시 시도하세요."
)

INTERVALS = {
    StockPricePeriod.DAY: "10분",
    StockPricePeriod.WEEK: "1시간",
    StockPricePeriod.MONTH: "1일",
    StockPricePeriod.THREE_MONTHS: "1일",
    StockPricePeriod.YEAR: "1주",
}
COLUMNS = ["시작", "끝", "최고", "최저", "시작 대비 등락률(%)"]
NO_DATA = "수집된 시세 없음"
MAX_NAME_LENGTH = 40


@dataclass(frozen=True)
class McpCaller:
    """인증을 마친 호출자"""

    user: User
    key: ApiKey


@dataclass(frozen=True)
class ToolOutput:
    text: str
    is_error: bool = False


class ToolError(Exception):
    """도구 오류로 돌려줄 문구. result는 로그에 남기는 값이다."""

    def __init__(self, result: str, message: str) -> None:
        super().__init__(message)
        self.result = result
        self.message = message


async def call_tool(
    caller: McpCaller, name: str, arguments: dict[str, Any] | None
) -> ToolOutput:
    """도구를 실행한다. 예외는 문구로 바꾸고 원인은 로그에만 남긴다."""
    started = perf_counter()
    key_id = str(caller.key.id)
    # 모르는 이름은 입력값이므로 로그에 남기지 않는다.
    tool = name if name in TOOL_NAMES else "unknown"
    try:
        result, output = "ok", ToolOutput(await _run(caller, name, arguments or {}))
    except ToolError as exc:
        result, output = exc.result, ToolOutput(exc.message, is_error=True)
    except ServiceUnavailableError:
        result, output = "unavailable", ToolOutput(UNAVAILABLE_MESSAGE, is_error=True)
    except Exception:
        logger.exception("MCP 도구 처리 실패: tool=%s key_id=%s", tool, key_id)
        result = "internal_error"
        output = ToolOutput(INTERNAL_ERROR_MESSAGE, is_error=True)
    logger.info(
        "MCP 도구 호출: tool=%s key_id=%s result=%s ms=%d",
        tool,
        key_id,
        result,
        (perf_counter() - started) * 1000,
    )
    return output


async def _run(caller: McpCaller, name: str, arguments: dict[str, Any]) -> str:
    # 틀린 인자와 없는 도구도 횟수에 들어가도록 제한을 먼저 본다.
    limit = caller.key.rate_limit.per_minute
    if (wait := rate_limit.acquire(str(caller.key.id), limit)) is not None:
        raise ToolError(
            "rate_limited",
            f"1분 호출 한도({limit}회)를 넘었습니다. {wait}초 뒤에 다시 호출하세요.",
        )
    now = get_now()
    if name == WATCHLIST_PRICES:
        body = await _watchlist_prices(caller.user, now)
    elif name == PRICE_SUMMARY:
        body = await _price_summary(caller.user, arguments, now)
    else:
        raise ToolError(
            "unknown_tool",
            f"없는 도구입니다. {', '.join(TOOL_NAMES)}만 쓸 수 있습니다.",
        )
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


@asynccontextmanager
async def _service(now: datetime) -> AsyncIterator[StockPriceService]:
    async with build_client() as client:
        yield StockPriceService(
            StockPriceRepository(client), WatchlistRepository(), now
        )


async def _watchlist_prices(user: User, now: datetime) -> dict[str, Any]:
    async with _service(now) as service:
        names = await service.watch_names(user)
        latest = await service.latest(user)
    stocks = []
    for item in latest.items:
        stock = {
            "code": item.code,
            "name": _clean_name(names.get(item.code)),
            "price": _number(item.price),
            "change_from_prev_day_pct": item.change_rate,
            "collected_at": _time(item.collected_at),
        }
        if item.price is None:
            stock["note"] = NO_DATA
        stocks.append(stock)
    return {"as_of": _time(latest.as_of), "delayed": latest.delayed, "stocks": stocks}


async def _price_summary(
    user: User, arguments: dict[str, Any], now: datetime
) -> dict[str, Any]:
    args = _parse_summary_args(arguments, now)
    async with _service(now) as service:
        try:
            found = await service.summary(
                user, args.codes, StockPricePeriod(args.period), args.base_date
            )
        except NotFoundError as exc:
            raise ToolError(
                "not_in_watchlist",
                f"{exc.message}. {WATCHLIST_PRICES}로 관심 종목을 확인하세요.",
            ) from exc
    return _summary_body(found)


def _parse_summary_args(arguments: dict[str, Any], now: datetime) -> PriceSummaryArgs:
    today = now.date()
    try:
        return PriceSummaryArgs.model_validate(arguments, context={"today": today})
    except ValidationError as exc:
        # 입력값과 pydantic의 메시지는 문구에 넣지 않는다.
        wrong = {
            "" if e["type"] == "extra_forbidden" else e["loc"][0] for e in exc.errors()
        }
    messages = {
        "codes": (
            "codes가 올바르지 않습니다. "
            "종목 코드(숫자와 영문 대문자 6~9자) 1~4개를 배열로 넣으세요."
        ),
        "period": (
            "period가 올바르지 않습니다. 1d, 1w, 1m, 3m, 1y 중 하나를 넣으세요."
        ),
        "base_date": (
            "base_date가 올바르지 않습니다. "
            f"2000-01-01부터 오늘({today}, KST)까지의 날짜를 YYYY-MM-DD로 넣으세요."
        ),
        "": "받지 않는 인자가 있습니다. codes, period, base_date만 넣으세요.",
    }
    raise ToolError(
        "invalid_argument", " ".join(m for k, m in messages.items() if k in wrong)
    )


def _summary_body(found: PeriodSummary) -> dict[str, Any]:
    first, last = found.days or (None, None)
    stocks = {}
    for stock in found.stocks:
        total = stock.total
        stocks[stock.code] = {
            "name": _clean_name(stock.name),
            "summary": _row(total),
            "first_at": _time(total.first_at if total else None),
            "last_at": _time(total.last_at if total else None),
            "data_short": stock.partial,
        }
        if total is None:
            stocks[stock.code]["note"] = NO_DATA

    notes = []
    if found.period is StockPricePeriod.DAY and first not in (None, found.base_date):
        notes.append("기준일에 수집된 시세가 없어 가장 가까운 이전 날의 자료입니다.")
    if any(stock.partial for stock in found.stocks):
        notes.append(
            "data_short가 true인 종목은 자료가 기간보다 짧습니다. "
            "summary는 first_at부터의 값입니다."
        )
    return {
        "period": found.period,
        "base_date": str(found.base_date),
        "range": {
            "from": str(first) if first else None,
            "to": str(last) if last else None,
        },
        "interval": INTERVALS[found.period],
        "columns": COLUMNS,
        "stocks": stocks,
        "buckets": [_bucket_body(bucket, found.period) for bucket in found.buckets],
        "notes": notes,
    }


def _bucket_body(bucket: Bucket, period: StockPricePeriod) -> dict[str, Any]:
    text = str(bucket.first)
    if bucket.hours:
        start, end = bucket.hours
        text += f" {start:%H:%M}~{end:%H:%M}"
    elif period is StockPricePeriod.YEAR:
        text += f"~{bucket.last}"
    body: dict[str, Any] = {"time": text}
    if bucket.state:
        body["state"] = bucket.state
    return body | {code: _row(value) for code, value in bucket.values.items()}


def _row(summary: Summary | None) -> list[float | None] | None:
    """COLUMNS 순서의 값 배열"""
    if summary is None:
        return None
    prices = (summary.first, summary.last, summary.high, summary.low)
    return [*map(_number, prices), _change_pct(summary.first, summary.last)]


def _change_pct(first: float, last: float) -> float | None:
    if first == 0:
        return None
    start = Decimal(str(first))
    pct = (Decimal(str(last)) - start) / start * 100
    # 0.0을 더해 -0.0을 0.0으로 바꾼다.
    return float(pct.quantize(Decimal("0.01"), ROUND_HALF_UP)) + 0.0


def _number(value: float | None) -> float | None:
    """정수인 가격은 소수점 없이 적는다."""
    return int(value) if value is not None and value.is_integer() else value


def _time(moment: datetime | None) -> str | None:
    return moment.isoformat(timespec="milliseconds") if moment else None


def _clean_name(name: str | None) -> str | None:
    """외부에서 온 이름을 한 줄로 만든다. 제어·서식 문자와 줄바꿈은 공백으로 바꾼다."""
    text = "".join(" " if unicodedata.category(c)[0] in "CZ" else c for c in name or "")
    return " ".join(text.split())[:MAX_NAME_LENGTH].rstrip() or None
