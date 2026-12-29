"""시세 조회의 범위 계산과 시각 축 만들기. 설계는 docs/stock-prices.md"""

import re
from calendar import monthrange
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Annotated

from fastapi import Depends

from app.core.config import settings
from app.core.exceptions import NotFoundError
from app.core.logger import KST
from app.routers.auth.models import User
from app.routers.stock_prices.repository import (
    Cell,
    LatestPrice,
    PriceStats,
    StockPriceRepository,
    run_all,
)
from app.routers.stock_prices.schemas import (
    STOCK_PRICE_CODE_PATTERN,
    LatestStockPrice,
    LatestStockPrices,
    StockPriceHistory,
    StockPricePeriod,
    StockPriceSeries,
)
from app.routers.stock_prices.summary import (
    PeriodSummary,
    StockSummary,
    SummaryGrid,
    build_buckets,
    merge_all,
)
from app.routers.watchlist.repository import WatchlistRepository

ONE_DAY = timedelta(days=1)
# 먼저 짧은 구간(가장 긴 연휴를 덮음)을 찾고, 없을 때만 긴 구간을 찾는다.
LOOKBACKS = (timedelta(days=14), timedelta(days=400))
# 수집이 이보다 늦으면 지연(delayed) 또는 자료 부족(1d의 partial)으로 본다.
TOLERANCE = timedelta(minutes=5)

STEPS = {
    StockPricePeriod.DAY: timedelta(minutes=1),
    StockPricePeriod.WEEK: timedelta(minutes=10),
    StockPricePeriod.MONTH: timedelta(hours=1),
    StockPricePeriod.THREE_MONTHS: ONE_DAY,
    StockPricePeriod.YEAR: ONE_DAY,
}
# 구간 요약에서 VM에 요청하는 간격. 1y는 1일 요약을 받아 주로 묶는다.
SUMMARY_STEPS = {
    StockPricePeriod.DAY: timedelta(minutes=10),
    StockPricePeriod.WEEK: timedelta(hours=1),
    StockPricePeriod.MONTH: ONE_DAY,
    StockPricePeriod.THREE_MONTHS: ONE_DAY,
    StockPricePeriod.YEAR: ONE_DAY,
}
PERIOD_MONTHS = {
    StockPricePeriod.MONTH: 1,
    StockPricePeriod.THREE_MONTHS: 3,
    StockPricePeriod.YEAR: 12,
}


def get_now() -> datetime:
    """현재 시각(KST). 테스트에서 바꿔 끼운다."""
    return datetime.now(KST)


def at_kst(day: date, clock: time = time.min) -> datetime:
    return datetime.combine(day, clock, KST)


def subtract_months(day: date, months: int) -> date:
    """달을 뺀 날짜. 그 날짜가 없으면 그 달의 말일로 한다."""
    year, month0 = divmod(day.year * 12 + day.month - 1 - months, 12)
    last_day = monthrange(year, month0 + 1)[1]
    return date(year, month0 + 1, min(day.day, last_day))


def first_day(period: StockPricePeriod, base: date) -> date:
    """1d를 뺀 기간의 시작일. 기준일을 포함해 센다."""
    if period is StockPricePeriod.WEEK:
        return base - timedelta(days=6)
    return subtract_months(base, PERIOD_MONTHS[period]) + ONE_DAY


@dataclass(frozen=True)
class Grid:
    """first부터 last까지 하루 단위로 나눈 칸. 칸은 끝 시각으로 나타낸다."""

    first: date
    last: date
    step: timedelta

    @property
    def daily(self) -> bool:
        return self.step == ONE_DAY

    def slots(self, day: date) -> list[datetime]:
        if self.daily:
            return [at_kst(day + ONE_DAY)]
        opening = at_kst(day, settings.stock_market_open)
        closing = at_kst(day, settings.stock_market_close)
        # 올림 나눗셈: 장 종료가 간격과 맞지 않으면 마지막 칸은 종료를 넘긴다.
        count = -((opening - closing) // self.step)
        return [opening + k * self.step for k in range(1, count + 1)]

    @property
    def start(self) -> datetime:
        return self.slots(self.first)[0]

    @property
    def end(self) -> datetime:
        return self.slots(self.last)[-1]

    @property
    def days(self) -> list[date]:
        count = (self.last - self.first).days + 1
        return [self.first + timedelta(days=i) for i in range(count)]


def build_axis(
    grid: Grid, cells: dict[str, dict[int, Cell]], codes: Sequence[str]
) -> tuple[list[datetime], dict[str, list[float | None]]]:
    """모든 종목이 함께 쓰는 시각 축과 종목별 가격을 만든다."""
    # (날짜, 칸의 끝, 종목 순서대로의 칸)
    rows: list[tuple[date, datetime, list[Cell | None]]] = []
    for day in grid.days:
        day_rows = [
            (day, slot, [cells.get(c, {}).get(int(slot.timestamp())) for c in codes])
            for slot in grid.slots(day)
        ]
        # 어느 종목도 자료가 없는 날(주말, 휴장일)은 축에 넣지 않는다.
        if any(any(row) for _, _, row in day_rows):
            rows += day_rows

    # 양 끝에서 모든 종목이 빈 칸을 뺀다 (수집 시작 전, 아직 오지 않은 시각).
    filled = [i for i, (_, _, row) in enumerate(rows) if any(row)]
    rows = rows[filled[0] : filled[-1] + 1] if filled else []

    times: list[datetime] = []
    for i, (day, slot, row) in enumerate(rows):
        collected = [cell.collected_at for cell in row if cell]
        if grid.daily:
            times.append(max(collected))
            continue
        shown = min(slot, at_kst(day, settings.stock_market_close))
        # 마지막 칸은 아직 진행 중일 수 있으므로 마지막 수집 시각을 넘지 않게 한다.
        times.append(min(shown, max(collected)) if i == len(rows) - 1 else shown)

    prices = {
        code: [cell.price if (cell := row[n]) else None for _, _, row in rows]
        for n, code in enumerate(codes)
    }
    return times, prices


def is_partial(period: StockPricePeriod, first: date, stats: PriceStats) -> bool:
    """자료가 기간보다 짧은지"""
    if stats.first_at is None:
        return False
    if period is StockPricePeriod.DAY:
        return stats.first_at > at_kst(first, settings.stock_market_open) + TOLERANCE
    return stats.first_at.date() > first and not stats.has_before


def is_collecting_time(now: datetime) -> bool:
    """수집 지연을 확인할 시간인지 (평일, 장 시작 5분 뒤부터 종료 전)"""
    today = now.date()
    return now.weekday() < 5 and at_kst(
        today, settings.stock_market_open
    ) + TOLERANCE <= now < at_kst(today, settings.stock_market_close)


class StockPriceService:
    """수집된 시세 조회. 본인 관심 종목만 볼 수 있다."""

    def __init__(
        self,
        prices: Annotated[StockPriceRepository, Depends()],
        watchlist: Annotated[WatchlistRepository, Depends()],
        now: Annotated[datetime, Depends(get_now)],
    ) -> None:
        self.prices = prices
        self.watchlist = watchlist
        self.now = now

    async def _watch_codes(self, user: User) -> list[str]:
        items = await self.watchlist.list_by_user(user.id)
        return [item.code for item in items if item.code is not None]

    async def watch_names(self, user: User) -> dict[str, str | None]:
        """관심 종목의 코드별 이름"""
        items = await self.watchlist.list_by_user(user.id)
        return {item.code: item.name for item in items if item.code is not None}

    async def latest(self, user: User) -> LatestStockPrices:
        """관심 종목 전체의 최근 시세"""
        codes = await self._watch_codes(user)
        # 형식이 다른 코드는 쿼리에 넣지 않고 시세 없음으로 돌려준다.
        valid = [c for c in codes if re.fullmatch(STOCK_PRICE_CODE_PATTERN, c)]
        found: dict[str, LatestPrice] = {}
        delayed = False
        if valid:
            async with self.prices.deadline():
                found, delayed = await run_all(
                    self._find_latest(valid), self._is_delayed()
                )

        items = []
        for code in codes:
            price = found.get(code)
            items.append(
                LatestStockPrice(
                    code=code,
                    price=price.price if price else None,
                    change_rate=price.change_rate if price else None,
                    collected_at=price.collected_at if price else None,
                )
            )
        as_of = max((p.collected_at for p in found.values()), default=None)
        return LatestStockPrices(
            as_of=as_of, delayed=as_of is not None and delayed, items=items
        )

    async def _find_latest(self, codes: list[str]) -> dict[str, LatestPrice]:
        found: dict[str, LatestPrice] = {}
        for window in LOOKBACKS:
            missing = [c for c in codes if c not in found]
            if missing:
                found |= await self.prices.latest(missing, window, self.now)
        return found

    async def _is_delayed(self) -> bool:
        if not is_collecting_time(self.now):
            return False
        since_midnight = self.now - at_kst(self.now.date())
        last = await self.prices.last_collected_at(since_midnight, self.now)
        # 오늘 수집한 값이 없으면 휴장일로 본다.
        return last is not None and self.now - last > TOLERANCE

    async def history(
        self,
        user: User,
        codes: Sequence[str],
        period: StockPricePeriod,
        base_date: date | None = None,
    ) -> StockPriceHistory:
        """기준일(없으면 오늘)을 끝으로 하는 기간별 시세.

        관심 종목이 아닌 코드가 있으면 시세를 조회하지 않는다.
        """
        codes = list(dict.fromkeys(codes))
        if not set(codes) <= set(await self._watch_codes(user)):
            raise NotFoundError("관심 주식에 등록되지 않은 종목입니다.")

        times: list[datetime] = []
        prices: dict[str, list[float | None]] = {code: [] for code in codes}
        stats: dict[str, PriceStats] = {}
        async with self.prices.deadline():
            grid = await self._grid(codes, period, base_date or self.now.date())
            if grid is not None:
                until = min(at_kst(grid.last + ONE_DAY), self.now)
                cells, stats = await run_all(
                    self.prices.cells(codes, grid.start, grid.end, grid.step),
                    self.prices.stats(
                        codes,
                        at_kst(grid.first),
                        until,
                        include_before=period is not StockPricePeriod.DAY,
                    ),
                )
                times, prices = build_axis(grid, cells, codes)

        series = []
        for code in codes:
            stat = stats.get(code, PriceStats())
            series.append(
                StockPriceSeries(
                    code=code,
                    prices=prices[code],
                    first_at=stat.first_at,
                    last_at=stat.last_at,
                    high=stat.high,
                    low=stat.low,
                    partial=grid is not None and is_partial(period, grid.first, stat),
                )
            )
        return StockPriceHistory(period=period, times=times, series=series)

    async def _grid(
        self, codes: list[str], period: StockPricePeriod, base: date
    ) -> Grid | None:
        """조회할 칸. 1d인데 최근 거래일이 없으면 None."""
        days = await self._days(codes, period, base)
        return Grid(*days, STEPS[period]) if days else None

    async def _days(
        self, codes: list[str], period: StockPricePeriod, base: date
    ) -> tuple[date, date] | None:
        """조회할 첫날과 마지막 날. 1d인데 최근 거래일이 없으면 None."""
        if period is not StockPricePeriod.DAY:
            return first_day(period, base), base
        # 과거 기준일이면 그날이 끝나는 시각까지만 찾는다.
        until = min(at_kst(base + ONE_DAY), self.now)
        for window in LOOKBACKS:
            last = await self.prices.last_collected_at(window, until, codes)
            if last is not None:
                # 다음 날 0시 정각의 표본이 있어도 기준일을 넘지 않는다.
                day = min(last.date(), base)
                return day, day
        return None

    async def summary(
        self,
        user: User,
        codes: Sequence[str],
        period: StockPricePeriod,
        base_date: date | None = None,
    ) -> PeriodSummary:
        """기준일(없으면 오늘)을 끝으로 하는 기간의 전체 요약과 구간 요약.

        관심 종목이 아닌 코드가 있으면 시세를 조회하지 않는다.
        """
        codes = list(dict.fromkeys(codes))
        names = await self.watch_names(user)
        if unknown := [c for c in codes if c not in names]:
            raise NotFoundError(f"관심 종목이 아닌 코드입니다: {', '.join(unknown)}")

        base = base_date or self.now.date()
        buckets, before = [], set()
        async with self.prices.deadline():
            days = await self._days(codes, period, base)
            if days is not None:
                grid = SummaryGrid(
                    *days,
                    step=SUMMARY_STEPS[period],
                    weekly=period is StockPricePeriod.YEAR,
                )
                cells = self.prices.summaries(codes, grid.start, grid.end, grid.step)
                if period is StockPricePeriod.DAY:
                    found = await cells
                else:
                    found, before = await run_all(
                        cells, self.prices.codes_with_data(codes, at_kst(grid.first))
                    )
                buckets = build_buckets(grid, found, codes, self.now)

        stocks = []
        for code in codes:
            total = merge_all(b.values[code] for b in buckets)
            stats = PriceStats(
                first_at=total.first_at if total else None, has_before=code in before
            )
            partial = days is not None and is_partial(period, days[0], stats)
            stocks.append(StockSummary(code, names[code], total, partial))
        return PeriodSummary(
            period=period, base_date=base, days=days, stocks=stocks, buckets=buckets
        )


StockPriceServiceDep = Annotated[StockPriceService, Depends()]
