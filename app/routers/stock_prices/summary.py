"""구간 요약의 구간 배정과 합치기. VM과 DB를 모른다. 설계는 docs/stock-prices.md 11장"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from enum import StrEnum
from functools import reduce

from app.core.config import settings
from app.core.logger import KST
from app.routers.stock_prices.schemas import StockPricePeriod

ONE_DAY = timedelta(days=1)

# (날짜, 그날의 구간 번호). 1일은 번호가 항상 1이고, 1주는 날짜가 월요일이다.
type Slot = tuple[date, int]


@dataclass(frozen=True)
class Summary:
    """어떤 범위의 시작, 끝, 최고, 최저. 칸, 구간, 기간 전체가 함께 쓴다."""

    first: float
    first_at: datetime
    last: float
    last_at: datetime
    high: float
    low: float


def merge(a: Summary, b: Summary) -> Summary:
    """두 범위를 합친다. 시각으로 고르므로 순서에 관계없이 결과가 같다."""
    first_at, first = min((a.first_at, a.first), (b.first_at, b.first))
    last_at, last = max((a.last_at, a.last), (b.last_at, b.last))
    return Summary(
        first=first,
        first_at=first_at,
        last=last,
        last_at=last_at,
        high=max(a.high, b.high),
        low=min(a.low, b.low),
    )


def merge_all(items: Iterable[Summary | None]) -> Summary | None:
    found = [item for item in items if item is not None]
    return reduce(merge, found) if found else None


class BucketState(StrEnum):
    IN_PROGRESS = "진행 중"
    CLIPPED = "일부만 포함"


@dataclass(frozen=True)
class Bucket:
    """구간 하나. first와 last는 실제로 계산한 첫날과 마지막 날이다."""

    first: date
    last: date
    # 10분과 1시간 구간의 시작, 끝 시각
    hours: tuple[time, time] | None
    state: BucketState | None
    values: dict[str, Summary | None]


@dataclass(frozen=True)
class StockSummary:
    code: str
    name: str | None
    # 기간 전체의 요약. 자료가 없으면 None
    total: Summary | None
    # 자료가 기간보다 짧은지
    partial: bool


@dataclass(frozen=True)
class PeriodSummary:
    period: StockPricePeriod
    base_date: date
    # 실제로 조회한 첫날과 마지막 날. 1d에서 자료를 찾지 못하면 None
    days: tuple[date, date] | None
    stocks: list[StockSummary]
    buckets: list[Bucket]


@dataclass(frozen=True)
class SummaryGrid:
    """first부터 last까지 하루 전체를 step으로 나눈 칸. 칸은 끝 시각으로 나타낸다."""

    first: date
    last: date
    step: timedelta
    weekly: bool = False

    @property
    def start(self) -> datetime:
        """첫날 0시 뒤의 첫 칸. 칸의 경계를 장 시작에 맞춘다."""
        midnight = datetime.combine(self.first, time.min, KST)
        if self.step == ONE_DAY:
            return midnight + ONE_DAY
        offset = (_opening(self.first) - midnight) % self.step
        return midnight + offset + self.step

    @property
    def end(self) -> datetime:
        """마지막 날이 끝나는 0시를 넘지 않는 마지막 칸"""
        limit = datetime.combine(self.last + ONE_DAY, time.min, KST)
        return limit - (limit - self.start) % self.step

    @property
    def per_day(self) -> int:
        """하루의 구간 수. 장 종료가 간격과 맞지 않으면 마지막 구간이 짧다."""
        if self.step == ONE_DAY:
            return 1
        return -((_opening(self.first) - _closing(self.first)) // self.step)

    def slot(self, t: int) -> Slot:
        """칸이 들어갈 구간. 모든 칸이 꼭 한 구간에 들어간다."""
        end = datetime.fromtimestamp(t, KST)
        day = (end - self.step).date()
        if self.weekly:
            return day - timedelta(days=day.weekday()), 1
        # 장 시작 정각까지의 칸은 첫 구간, 장 종료를 넘긴 칸은 마지막 구간에 넣는다.
        number = (end - _opening(day)) // self.step
        return day, min(max(number, 1), self.per_day)

    def bucket(
        self, slot: Slot, values: dict[str, Summary | None], now: datetime
    ) -> Bucket:
        day, number = slot
        if self.weekly:
            friday, sunday = day + timedelta(days=4), day + timedelta(days=6)
            today = now.date()
            state = None
            if self.last == today and day <= today <= sunday and _closing(friday) > now:
                state = BucketState.IN_PROGRESS
            elif day < self.first or (self.last < friday and self.last < today):
                state = BucketState.CLIPPED
            return Bucket(
                max(day, self.first), min(sunday, self.last), None, state, values
            )

        end, hours = _closing(day), None
        if self.step != ONE_DAY:
            start = _opening(day) + (number - 1) * self.step
            end = min(start + self.step, end)
            hours = start.time(), end.time()
        state = BucketState.IN_PROGRESS if end > now else None
        return Bucket(day, day, hours, state, values)


def _opening(day: date) -> datetime:
    return datetime.combine(day, settings.stock_market_open, KST)


def _closing(day: date) -> datetime:
    return datetime.combine(day, settings.stock_market_close, KST)


def build_buckets(
    grid: SummaryGrid,
    cells: dict[str, dict[int, Summary]],
    codes: Sequence[str],
    now: datetime,
) -> list[Bucket]:
    """칸을 구간으로 합치고, 모든 종목이 함께 쓰는 구간 목록을 만든다."""
    found: dict[Slot, dict[str, Summary]] = {}
    for code in codes:
        for t, cell in cells.get(code, {}).items():
            values = found.setdefault(grid.slot(t), {})
            values[code] = merge(values[code], cell) if code in values else cell
    if not found:
        return []

    # 자료가 있는 날의 구간을 모두 잇고, 맨 앞과 맨 뒤의 빈 구간은 뺀다.
    first, last = min(found), max(found)
    slots = [
        (day, number)
        for day in sorted({day for day, _ in found})
        for number in range(1, grid.per_day + 1)
        if first <= (day, number) <= last
    ]
    return [
        grid.bucket(slot, {c: found.get(slot, {}).get(c) for c in codes}, now)
        for slot in slots
    ]
