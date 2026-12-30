"""VictoriaMetrics(VM) 시세 조회. 설계는 docs/stock-prices.md"""

import asyncio
import logging
import math
from collections.abc import AsyncIterator, Coroutine, Iterable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import lru_cache
from ssl import SSLContext
from time import perf_counter
from typing import Annotated, Any, Literal

import httpx
from fastapi import Depends
from pydantic import BaseModel, FiniteFloat, ValidationError

from app.core.config import settings
from app.core.exceptions import ServiceUnavailableError
from app.core.log_entry import FileOnly
from app.core.logger import KST
from app.routers.stock_prices.summary import Summary, merge

logger = logging.getLogger(__name__)

UNAVAILABLE_MESSAGE = "시세를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요."

# 쿼리 하나에 넣는 종목 수 (VM의 쿼리 길이 제한 16KB 안에 들도록)
CODES_PER_QUERY = 100

# (code, name). 종목명이 바뀌면 같은 코드의 시계열이 여러 개가 된다.
type SeriesKey = tuple[str, str]


class InstantSeries(BaseModel):
    """즉시 조회의 시계열 하나. 값은 문자열로 오며 NaN일 수 있다."""

    metric: dict[str, str]
    value: tuple[FiniteFloat, float]


class RangeSeries(BaseModel):
    """범위 조회의 시계열 하나"""

    metric: dict[str, str]
    values: list[tuple[FiniteFloat, float]]


class VmData[S: BaseModel](BaseModel):
    result: list[S]


class VmResponse[S: BaseModel](BaseModel):
    """VM의 성공 응답. 모양이 다르면 VM 오류로 본다."""

    status: Literal["success"]
    data: VmData[S]


@dataclass(frozen=True)
class LatestPrice:
    price: float
    change_rate: float | None
    collected_at: datetime


@dataclass(frozen=True)
class Cell:
    """한 칸의 마지막 가격과 그 표본의 수집 시각"""

    price: float
    collected_at: datetime


@dataclass(frozen=True)
class PriceStats:
    """기간 전체의 통계"""

    high: float | None = None
    low: float | None = None
    first_at: datetime | None = None
    last_at: datetime | None = None
    # 기간 시작 전 10일 안에 표본이 있는지
    has_before: bool = False


@lru_cache
def _ssl_context() -> SSLContext:
    # 만드는 데 수십 ms가 걸리므로 요청마다 새로 만들지 않는다.
    return httpx.create_ssl_context()


def build_client(
    transport: httpx.AsyncBaseTransport | None = None,
) -> httpx.AsyncClient:
    auth = None
    if settings.vm_username:
        auth = httpx.BasicAuth(settings.vm_username, settings.vm_password)
    return httpx.AsyncClient(
        auth=auth,
        timeout=settings.vm_timeout_seconds,
        verify=_ssl_context(),
        transport=transport,
    )


async def get_vm_client() -> AsyncIterator[httpx.AsyncClient]:
    async with build_client() as client:
        yield client


async def run_all[T](*coroutines: Coroutine[Any, Any, T]) -> list[T]:
    """함께 실행하고, 하나가 실패하면 나머지를 취소한 뒤 예외를 올린다."""
    tasks = [asyncio.create_task(c) for c in coroutines]
    try:
        return await asyncio.gather(*tasks)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def _to_datetime(seconds: float) -> datetime:
    """VM이 준 유닉스 시각을 KST로 바꾼다."""
    try:
        return datetime.fromtimestamp(round(seconds, 3), KST)
    except (OverflowError, ValueError, OSError) as exc:
        logger.warning("VM 응답의 시각이 범위를 벗어남: %s", FileOnly(seconds, exc))
        raise ServiceUnavailableError(UNAVAILABLE_MESSAGE) from exc


def _epoch(moment: datetime) -> int:
    """유닉스 시각(초). 지금까지의 표본이 빠지지 않게 올림한다."""
    return math.ceil(moment.timestamp())


def _selector(codes: Iterable[str]) -> str:
    return f'{{code=~"{"|".join(codes)}"}}'


def _key(labels: dict[str, str]) -> SeriesKey:
    return labels["code"], labels.get("name", "")


class StockPriceRepository:
    """VM의 kr_stock_price, kr_stock_change_rate 조회

    codes에는 STOCK_PRICE_CODE_PATTERN을 통과한 코드만 1개 이상 넣는다.
    """

    def __init__(
        self, client: Annotated[httpx.AsyncClient, Depends(get_vm_client)]
    ) -> None:
        self.client = client

    @asynccontextmanager
    async def deadline(self) -> AsyncIterator[None]:
        """이 안의 VM 호출 전체를 VM_TIMEOUT_SECONDS 하나로 제한한다."""
        try:
            async with asyncio.timeout(settings.vm_timeout_seconds):
                yield
        except TimeoutError as exc:
            logger.warning("VM 조회 시간 초과 (%s초)", settings.vm_timeout_seconds)
            raise ServiceUnavailableError(UNAVAILABLE_MESSAGE) from exc

    async def latest(
        self, codes: Sequence[str], window: timedelta, now: datetime
    ) -> dict[str, LatestPrice]:
        """window 안에 값이 있는 종목의 마지막 시세"""
        chunks = [
            codes[i : i + CODES_PER_QUERY]
            for i in range(0, len(codes), CODES_PER_QUERY)
        ]
        found: dict[str, LatestPrice] = {}
        for part in await run_all(
            *(self._latest_chunk(chunk, window, now) for chunk in chunks)
        ):
            found.update(part)
        return found

    async def _latest_chunk(
        self, codes: Sequence[str], window: timedelta, now: datetime
    ) -> dict[str, LatestPrice]:
        s = _selector(codes)
        w = f"[{int(window.total_seconds())}s]"
        query = (
            "union("
            f'label_set(last_over_time(kr_stock_price{s}{w}), "stat", "price"), '
            f'label_set(tlast_over_time(kr_stock_price{s}{w}), "stat", "price_at"), '
            f'label_set(last_over_time(kr_stock_change_rate{s}{w}), "stat", "rate"), '
            f'label_set(tlast_over_time(kr_stock_change_rate{s}{w}), "stat", "rate_at")'
            ")"
        )
        stats: dict[SeriesKey, dict[str, float]] = {}
        for labels, value in await self._query(query, now, "code", "stat"):
            stats.setdefault(_key(labels), {})[labels["stat"]] = value

        latest: dict[str, LatestPrice] = {}
        for (code, _), stat in stats.items():
            if "price" not in stat or "price_at" not in stat:
                continue
            at = _to_datetime(stat["price_at"])
            if code in latest and latest[code].collected_at >= at:
                continue
            # 등락률은 가격과 같은 시각에 수집된 것만 쓴다.
            same_time = "rate_at" in stat and _to_datetime(stat["rate_at"]) == at
            latest[code] = LatestPrice(
                price=stat["price"],
                change_rate=stat.get("rate") if same_time else None,
                collected_at=at,
            )
        return latest

    async def last_collected_at(
        self, window: timedelta, now: datetime, codes: Sequence[str] | None = None
    ) -> datetime | None:
        """window 안의 마지막 수집 시각. codes가 None이면 수집 중인 전체 종목을 본다."""
        selector = "" if codes is None else _selector(codes)
        seconds = max(1, math.ceil(window.total_seconds()))
        result = await self._query(
            f"max(tlast_over_time(kr_stock_price{selector}[{seconds}s]))", now
        )
        return _to_datetime(result[0][1]) if result else None

    async def cells(
        self, codes: Sequence[str], start: datetime, end: datetime, step: timedelta
    ) -> dict[str, dict[int, Cell]]:
        """코드별 {칸의 끝 시각(유닉스 초): 칸}. 표본이 없는 칸은 들어 있지 않다."""
        seconds = int(step.total_seconds())
        selection = f"kr_stock_price{_selector(codes)}[{seconds}s]"
        found = await run_all(
            *(
                self._query_range(f"{func}({selection})", start, end, seconds)
                for func in ("last_over_time", "tlast_over_time")
            )
        )
        prices, times = ({_key(k): v for k, v in series} for series in found)
        cells: dict[str, dict[int, Cell]] = {}
        # 한쪽 조회에만 있는 칸은 두 호출 사이에 새 표본이 들어온 것이므로 버린다.
        for key in prices.keys() & times.keys():
            by_time = cells.setdefault(key[0], {})
            for t in prices[key].keys() & times[key].keys():
                cell = Cell(prices[key][t], _to_datetime(times[key][t]))
                # 이름이 다른 같은 코드의 시계열은 표본이 늦은 쪽을 쓴다.
                if t not in by_time or by_time[t].collected_at < cell.collected_at:
                    by_time[t] = cell
        return cells

    async def summaries(
        self, codes: Sequence[str], start: datetime, end: datetime, step: timedelta
    ) -> dict[str, dict[int, Summary]]:
        """코드별 {칸의 끝 시각(유닉스 초): 칸의 요약}. 표본이 없는 칸은 없다."""
        seconds = int(step.total_seconds())
        selection = f"kr_stock_price{_selector(codes)}[{seconds}s]"
        functions = {
            "first": "first_over_time",
            "first_at": "tfirst_over_time",
            "last": "last_over_time",
            "last_at": "tlast_over_time",
            "high": "max_over_time",
            "low": "min_over_time",
        }
        query = ", ".join(
            f'label_set({func}({selection}), "stat", "{stat}")'
            for stat, func in functions.items()
        )
        stats: dict[tuple[SeriesKey, int], dict[str, float]] = {}
        for labels, points in await self._query_range(
            f"union({query})", start, end, seconds, "stat"
        ):
            for t, value in points.items():
                stats.setdefault((_key(labels), t), {})[labels["stat"]] = value

        cells: dict[str, dict[int, Summary]] = {}
        for ((code, _), t), stat in stats.items():
            if not functions.keys() <= stat.keys():
                continue
            first, last = stat["first"], stat["last"]
            cell = Summary(
                first=first,
                first_at=_to_datetime(stat["first_at"]),
                last=last,
                last_at=_to_datetime(stat["last_at"]),
                # 계산하는 사이에 새 표본이 들어와도 시작과 끝이 범위를 벗어나지 않게 한다.
                high=max(stat["high"], first, last),
                low=min(stat["low"], first, last),
            )
            by_time = cells.setdefault(code, {})
            # 이름이 다른 같은 코드의 시계열은 합친다.
            by_time[t] = merge(by_time[t], cell) if t in by_time else cell
        return cells

    async def codes_with_data(self, codes: Sequence[str], until: datetime) -> set[str]:
        """until까지 10일 안에 표본이 있는 종목"""
        result = await self._query(
            f"sum(count_over_time(kr_stock_price{_selector(codes)}[10d])) by (code)",
            until,
            "code",
        )
        return {labels["code"] for labels, count in result if count > 0}

    async def stats(
        self,
        codes: Sequence[str],
        since: datetime,
        until: datetime,
        *,
        include_before: bool,
    ) -> dict[str, PriceStats]:
        """since부터 until까지의 최고, 최저, 첫 시각, 마지막 시각"""
        price = f"kr_stock_price{_selector(codes)}"
        seconds = max(1, _epoch(until) - _epoch(since))
        r = f"[{seconds}s]"
        parts = {
            "high": f"max(max_over_time({price}{r}))",
            "low": f"min(min_over_time({price}{r}))",
            "first_at": f"min(tfirst_over_time({price}{r}))",
            "last_at": f"max(tlast_over_time({price}{r}))",
        }
        if include_before:
            parts["before"] = f"sum(count_over_time({price}[10d] offset {seconds}s))"
        query = ", ".join(
            f'label_set({expr} by (code), "stat", "{stat}")'
            for stat, expr in parts.items()
        )
        found: dict[str, dict[str, float]] = {}
        for labels, value in await self._query(
            f"union({query})", until, "code", "stat"
        ):
            found.setdefault(labels["code"], {})[labels["stat"]] = value
        return {
            code: PriceStats(
                high=stat.get("high"),
                low=stat.get("low"),
                first_at=_to_datetime(stat["first_at"]) if "first_at" in stat else None,
                last_at=_to_datetime(stat["last_at"]) if "last_at" in stat else None,
                has_before=stat.get("before", 0) > 0,
            )
            for code, stat in found.items()
        }

    async def _query(
        self, query: str, at: datetime, *labels: str
    ) -> list[tuple[dict[str, str], float]]:
        """즉시 조회. (라벨, 값) 목록. labels는 시계열마다 꼭 있어야 하는 라벨이다."""
        result = await self._post(
            "query", {"query": query, "time": str(_epoch(at))}, InstantSeries, labels
        )
        return [(s.metric, s.value[1]) for s in result if math.isfinite(s.value[1])]

    async def _query_range(
        self,
        query: str,
        start: datetime,
        end: datetime,
        step_seconds: int,
        *labels: str,
    ) -> list[tuple[dict[str, str], dict[int, float]]]:
        """범위 조회. (라벨, {지점 시각(유닉스 초): 값}) 목록

        labels는 code 외에 시계열마다 꼭 있어야 하는 라벨이다.
        """
        result = await self._post(
            "query_range",
            {
                "query": query,
                "start": str(_epoch(start)),
                "end": str(_epoch(end)),
                "step": f"{step_seconds}s",
            },
            RangeSeries,
            ("code", *labels),
        )
        return [
            (s.metric, {round(t): v for t, v in s.values if math.isfinite(v)})
            for s in result
        ]

    async def _post[S: (InstantSeries, RangeSeries)](
        self, path: str, data: dict[str, str], series: type[S], labels: Sequence[str]
    ) -> list[S]:
        """VM을 호출하고 시계열 목록을 돌려준다. 원인은 로그에만 남긴다."""
        # nocache=1이 없으면 VM이 start/end를 옮겨 칸 경계가 KST와 어긋난다.
        data |= {"nocache": "1", "timeout": f"{settings.vm_timeout_seconds:g}s"}
        started = perf_counter()
        try:
            response = await self.client.post(
                f"{settings.vm_url}/api/v1/{path}", data=data
            )
        except (httpx.HTTPError, httpx.InvalidURL) as exc:
            logger.warning("VM %s 호출 실패: %s %s", path, type(exc).__name__, exc)
            raise ServiceUnavailableError(UNAVAILABLE_MESSAGE) from exc
        if response.is_success:
            try:
                body = VmResponse[series].model_validate_json(response.content)
            except ValidationError:
                pass  # 아래에서 오류 응답과 함께 처리한다.
            else:
                result = body.data.result
                if all(label in s.metric for s in result for label in labels):
                    logger.debug(
                        "VM %s 조회 시계열=%d ms=%d",
                        path,
                        len(result),
                        (perf_counter() - started) * 1000,
                    )
                    return result
        logger.warning(
            "VM %s 오류 응답: %s %.500s",
            path,
            response.status_code,
            FileOnly(response.text),
        )
        raise ServiceUnavailableError(UNAVAILABLE_MESSAGE)
