"""MCP 응답을 줄이고 시세 답변을 만든다. 설계는 docs/chat-stock.md 7장

DB와 LLM을 쓰지 않는 순수 함수만 둔다.
"""

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from app.routers.mcp.tools import NO_DATA, PRICE_SUMMARY, TOOL_NAMES

# ---- LLM에 주는 글자 수의 상한 ----

MAX_RESULT_CHARS = 1500
MAX_BUCKETS_CHARS = 3500
MAX_TOTAL_CHARS = 5500

MAX_LINES = 20
MAX_NAMES = 3

# ---- 고정 문구 ----

NO_WATCHLIST = (
    "관심 종목이 없습니다. 관심 종목을 추가하면 수집된 시세를 볼 수 있습니다."
)
BAD_PERIOD = (
    "시세는 1일, 1주, 1개월, 3개월, 1년 단위로만 조회할 수 있습니다. "
    "이 중 하나로 다시 질문해 주세요."
)
UNAVAILABLE = (
    "시세 서버에 일시적인 문제가 있어 조회하지 못했습니다. 잠시 뒤 다시 질문해 주세요."
)
NOT_FOUND = (
    "질문에 맞는 시세를 조회하지 못했습니다. 종목과 기간을 적어 다시 질문해 주세요."
)
DELAYED = "시세 수집이 늦어지고 있어 지금 가격과 다를 수 있습니다."
PREVIOUS_DAY = "기준일에 수집된 시세가 없어 가장 가까운 이전 날의 자료입니다."
MULTI_FLOW = (
    "여러 종목을 함께 조회해 구간별 흐름은 보지 않았습니다. "
    "한 종목씩 질문하면 볼 수 있습니다."
)
PARTIAL = "일부 시세는 조회하지 못했습니다. 잠시 뒤 다시 질문해 주세요."
NO_ADVICE = "매매 판단, 예측, 변동 원인은 답하지 않습니다."
DOC_SEPARATE = "문서에 대한 내용은 따로 질문해 주세요."
DOC_HINT = "사내 문서에 대한 질문이면 '문서에서'를 넣어 다시 질문해 주세요."

UNKNOWN = "알 수 없음"
PERIOD_NAMES = {"1d": "1일", "1w": "1주", "1m": "1개월", "3m": "3개월", "1y": "1년"}


def limited(total: int, shown: int) -> str:
    return f"설명은 관심 종목 {total}개 중 {shown}개만 보고 썼습니다."


def _join_names(names: list[str]) -> str:
    text = ", ".join(names[:MAX_NAMES])
    if len(names) > MAX_NAMES:
        text += f" 외 {len(names) - MAX_NAMES}개"
    return text


def not_watched(names: list[str]) -> str:
    text = _join_names(names)
    return f"{text}은(는) 관심 종목이 아니라 시세를 조회할 수 없습니다."


def missing(names: list[str]) -> str:
    return f"{_join_names(names)}은(는) 조회하지 못했습니다. 따로 질문해 주세요."


def missing_periods(periods: list[str]) -> str:
    names = ", ".join(PERIOD_NAMES[period] for period in periods)
    return f"{names} 시세는 조회하지 못했습니다."


def no_period(names: list[str]) -> str:
    owner = f"{_join_names(names)}의 " if names else ""
    return (
        f"{owner}기간 시세는 조회하지 못했습니다. "
        "종목과 기간을 적어 다시 질문해 주세요."
    )


def some_watched(total: int, found: int, *, has_prices: bool) -> str:
    # 현재가는 모두 적었으면 기간 시세만 모자란 것이다.
    subject = "기간 시세는 " if has_prices else ""
    return f"{subject}관심 종목 {total}개 중 {found}개만 조회했습니다."


def only_found(name: str) -> str:
    return f"질문에서 {name}만 찾았습니다. 다른 종목은 등록된 이름으로 적어 주세요."


# ---- 도구 결과 ----


@dataclass(frozen=True)
class PriceResult:
    """get_watchlist_prices의 결과. data는 docs/mcp.md 5.1의 응답이다."""

    data: dict[str, Any]
    codes: list[str]

    @property
    def stocks(self) -> list[dict[str, Any]]:
        return [s for s in self.data["stocks"] if s["code"] in self.codes]

    @property
    def has_price(self) -> bool:
        return any(s["price"] is not None for s in self.stocks)


@dataclass(frozen=True)
class SummaryResult:
    """get_price_summary의 결과. data는 docs/mcp.md 5.2의 응답이다."""

    data: dict[str, Any]
    codes: list[str]

    @property
    def has_price(self) -> bool:
        return any(self.data["stocks"][c]["summary"] for c in self.codes)

    @property
    def title(self) -> str:
        """예: 1주 2026-12-23~2026-12-29. 실제로 조회한 날짜를 적는다."""
        first, last = self.data["range"]["from"], self.data["range"]["to"]
        name = PERIOD_NAMES[self.data["period"]]
        if self.data["period"] == "1d":
            return f"{name} {first or self.data['base_date']}"
        return f"{name} {first}~{last}"

    @property
    def is_previous_day(self) -> bool:
        first = self.data["range"]["from"]
        return self.data["period"] == "1d" and first not in (
            None,
            self.data["base_date"],
        )


type Result = PriceResult | SummaryResult


def select(tool: str, data: dict[str, Any], asked: list[str]) -> Result:
    """질문에서 찾은 종목만 고른다. 찾지 못했으면 결과의 모든 종목이다."""
    is_summary = tool == PRICE_SUMMARY
    stocks = data["stocks"]
    codes = list(stocks) if is_summary else [s["code"] for s in stocks]
    codes = [c for c in codes if not asked or c in asked]
    return SummaryResult(data, codes) if is_summary else PriceResult(data, codes)


# ---- 값의 표시 ----


def _won(value: float | None) -> str:
    return UNKNOWN if value is None else f"{value:,}원"


def _rate(value: float | None, unit: str = "%") -> str:
    if value is None:
        return UNKNOWN
    text = f"{value:+.2f}"
    return ("0.00" if float(text) == 0 else text) + unit


def _minute(moment: str) -> str:
    return f"{datetime.fromisoformat(moment):%Y-%m-%d %H:%M}"


def _label(name: str | None, code: str) -> str:
    return f"{name}({code})" if name else code


def _price_text(stock: dict[str, Any]) -> str:
    if stock["price"] is None:
        return NO_DATA
    rate = _rate(stock["change_from_prev_day_pct"])
    return f"{_won(stock['price'])}, 전일 대비 {rate}"


def _summary_text(stock: dict[str, Any]) -> str:
    if not stock["summary"]:
        return NO_DATA
    first, last, high, low, rate = stock["summary"]
    text = (
        f"시작 {_won(first)}, 끝 {_won(last)}, 최고 {_won(high)}, 최저 {_won(low)}, "
        f"시작 대비 {_rate(rate)}"
    )
    if stock["data_short"]:
        text += f", {_minute(stock['first_at'])}부터의 자료"
    return text


# ---- LLM에 줄 글 ----


@dataclass(frozen=True)
class Reduced:
    """줄인 도구 결과와 그 안에 든 값"""

    text: str
    total: int
    shown: int
    has_buckets: bool = False
    # 설명의 숫자를 검사할 때 쓴다.
    prices: set[Decimal] = field(default_factory=set)
    rates: set[Decimal] = field(default_factory=set)
    # 설명에 적힌 종목 코드를 가격으로 읽지 않게 한다.
    codes: tuple[str, ...] = ()


def reduce_result(result: Result, *, flow: bool, used: int) -> Reduced:
    """LLM에 줄 짧은 글로 바꾼다. used는 이 질문에서 이미 준 글자 수다."""
    if isinstance(result, PriceResult):
        stocks = result.stocks
        times = [s["collected_at"] for s in stocks if s["collected_at"]]
        title = "[관심 종목 시세]"
        if times:
            title += f" 기준 {_minute(max(times))} (KST)"
        lines = [f"{_label(s['name'], s['code'])}: {_price_text(s)}" for s in stocks]
        values = [([s["price"]], s["change_from_prev_day_pct"]) for s in stocks]
        buckets = []
    else:
        stocks = [result.data["stocks"][code] for code in result.codes]
        title = f"[기간 시세] {result.title}"
        lines = [
            f"{_label(stock['name'], code)}: {_summary_text(stock)}"
            for code, stock in zip(result.codes, stocks, strict=True)
        ]
        values = [
            (row[:4], row[4]) for row in (s["summary"] or [None] * 5 for s in stocks)
        ]
        buckets = _bucket_rows(result) if flow and len(result.codes) == 1 else []

    codes = tuple(result.codes)
    remaining = max(MAX_TOTAL_CHARS - used, 0)
    if buckets:
        header = "구간별 값 (시작/끝/최고/최저/시작 대비 %)"
        text = "\n".join([title, *lines, header, *(line for line, _ in buckets)])
        if len(text) <= min(MAX_BUCKETS_CHARS, remaining):
            values += [(row[:4], row[4]) for _, row in buckets]
            return Reduced(text, 1, 1, True, *_known_values(values), codes)

    # 넘치면 뒤의 종목부터 뺀다.
    limit = min(MAX_RESULT_CHARS, remaining)
    text = title[:limit]
    shown = 0
    for line in lines:
        if len(text) + 1 + len(line) > limit:
            break
        text += f"\n{line}"
        shown += 1
    return Reduced(
        text, len(lines), shown, False, *_known_values(values[:shown]), codes
    )


def _bucket_rows(result: SummaryResult) -> list[tuple[str, list[float | None]]]:
    """값이 있는 구간의 (줄, 값)"""
    [code] = result.codes
    rows = []
    for bucket in result.data["buckets"]:
        if not (row := bucket[code]):
            continue
        time = bucket["time"]
        if result.data["period"] == "1y":
            # 2025-12-17~2025-12-21 → 25-12-17~12-21
            first, last = time.split("~")
            time = f"{first[2:]}~{last[5:]}"
        else:
            time = time[5:]
        state = f" {bucket['state']}" if "state" in bucket else ""
        prices = "/".join(str(price) for price in row[:4])
        rows.append((f"{time}{state} {prices}/{_rate(row[4], unit='')}", row))
    return rows


def _known_values(
    rows: Iterable[tuple[list[float | None], float | None]],
) -> tuple[set[Decimal], set[Decimal]]:
    prices, rates = set(), set()
    for row, rate in rows:
        prices |= {Decimal(str(price)) for price in row if price is not None}
        if rate is not None:
            rates.add(abs(Decimal(f"{rate:.2f}")))
    return prices, rates


# ---- 답변 ----


def render_results(
    results: list[Result], asked: list[str], *, keep_all: bool = False
) -> str:
    """조회 결과의 숫자를 적는다. 현재가를 먼저, 기간을 다음에 적는다.

    keep_all이면 관심 종목 전체를 물은 것이므로 현재가의 종목을 거르지 않는다.
    """
    summaries = [r for r in results if isinstance(r, SummaryResult)]
    # 질문에서 종목을 찾지 못했으면 기간을 조회한 종목만 적는다.
    wanted = asked or [code for r in summaries for code in r.codes]
    if keep_all:
        wanted = []

    # 줄과 그 줄의 수집 시각. 같은 조건으로 여러 번 조회했으면 마지막 것만 적는다.
    prices: dict[str, tuple[str, str | None]] = {}
    periods: dict[tuple[str, str], tuple[str, str | None]] = {}
    for result in results:
        if isinstance(result, PriceResult):
            for stock in result.stocks:
                if not wanted or stock["code"] in wanted:
                    label = _label(stock["name"], stock["code"])
                    line = f"{label} {_price_text(stock)}"
                    prices[stock["code"]] = (line, stock["collected_at"])
            continue
        for code in result.codes:
            stock = result.data["stocks"][code]
            label = _label(stock["name"], code)
            line = f"{label} {result.title}: {_summary_text(stock)}"
            periods[code, result.title] = (line, stock["last_at"])

    groups = [list(rows.values()) for rows in (prices, periods)]
    shown = [rows[:MAX_LINES] for rows in groups]
    minutes = [_minute(at) for rows in shown for _, at in rows if at]
    latest = max(minutes, default=None)
    lines = ["[조회 결과]" + (f" 기준 {latest} (KST)" if latest else "")]
    for rows, visible in zip(groups, shown, strict=True):
        for line, at in visible:
            other = at and _minute(at) != latest
            lines.append(f"{line} ({_minute(at)} 기준)" if other else line)
        if len(rows) > len(visible):
            lines.append(f"외 {len(rows) - len(visible)}개")
    return "\n".join(lines)


def join_answer(body: str, explanation: str, notes: list[str]) -> str:
    return "\n\n".join(filter(None, (body, explanation, "\n".join(notes))))


def clean_explanation(text: str) -> str:
    """화면이 마크다운을 그리지 않으므로 기호를 지운다."""
    return re.sub(r"[*#`]", "", text).strip()


def cut_unfinished(text: str) -> str:
    """길이 제한으로 끊긴 설명에서 끝난 문장까지만 남긴다."""
    return text[: text.rfind("다.") + 2] if "다." in text else ""


def looks_like_tool_call(text: str) -> bool:
    """모델이 도구 호출을 글로 썼는지"""
    text = text.casefold()
    return any(mark in text for mark in ("{", "<tool_call", *TOOL_NAMES))


# ---- 숫자 검사 ----

_NUMBER = r"\d+(?:,\d{3})*(?:\.\d+)?"
_RATE = re.compile(rf"({_NUMBER}) ?(?:%|퍼센트|프로)")
# "7만 1,200원", "7만원", "71,200원"
_AMOUNT = re.compile(rf"(?:({_NUMBER}) ?만 ?)?({_NUMBER})? ?원(?!인|래|하|활|칙)")
_COMMA_NUMBER = re.compile(r"\d+(?:,\d{3})+(?:\.\d+)?")
# 가격으로 보지 않는 날짜와 시각
_DATE = re.compile(
    r"(?<!\d)(?:19|20)\d{2}(?: ?년| ?[-./] ?\d{1,2}(?: ?[-./] ?\d{1,2})?(?!\d))"
    r"|\d{1,2}:\d{2}(?::\d{2})?"
)
# 단위도 쉼표도 없는 "71200"
_BARE_NUMBER = re.compile(r"\d{4,}(?:\.\d+)?(?!\d| ?(?:개|건|명|종목))")
# 읽을 수 없는 표현. "71,200원 대비"는 어림한 값이 아니다.
_UNREADABLE = re.compile(
    r"\d ?억|\d ?[조천백십](?= ?[\d만원천백십억])"
    r"|\d ?(?:%|퍼센트|프로) ?(?:p|포인트)|원 ?대(?!비)"
)


def numbers_match(text: str, reduced: Iterable[Reduced]) -> bool:
    """설명에 적힌 가격과 등락률이 모두 LLM에 준 값인지. 읽을 수 없으면 False."""
    known = list(reduced)
    prices = set().union(*(r.prices for r in known))
    rates = set().union(*(r.rates for r in known))
    text = unicodedata.normalize("NFKC", text).casefold()
    text = " ".join(text.split())
    if _UNREADABLE.search(text):
        return False

    found_rates = [_decimal(m[1]) for m in _RATE.finditer(text)]
    text = _RATE.sub(" ", text)
    found_prices = [
        _decimal(m[1] or "0") * 10000 + _decimal(m[2] or "0")
        for m in _AMOUNT.finditer(text)
        if m[1] or m[2]
    ]
    text = _AMOUNT.sub(" ", text)
    # 남은 "7만"은 "7만 선"처럼 어림한 가격이다.
    if re.search(r"\d ?만(?!큼)", text):
        return False
    found_prices += [_decimal(m[0]) for m in _COMMA_NUMBER.finditer(text)]
    text = _COMMA_NUMBER.sub(" ", text)
    for code in {code.casefold() for r in known for code in r.codes}:
        text = re.sub(rf"(?<![\da-z]){re.escape(code)}(?![\da-z])", " ", text)
    text = _DATE.sub(" ", text)
    found_prices += [_decimal(m[0]) for m in _BARE_NUMBER.finditer(text)]
    return prices.issuperset(found_prices) and rates.issuperset(found_rates)


def _decimal(number: str) -> Decimal:
    return Decimal(number.replace(",", ""))
