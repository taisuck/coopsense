"""시세 조회 API (#65). 표본으로 답을 계산하는 가짜 VictoriaMetrics를 쓴다."""

import asyncio
import base64
import json
import math
import re
import traceback
from collections import defaultdict
from collections.abc import Callable
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qsl

import httpx
import pytest
import yaml
from bson import ObjectId
from pydantic import ValidationError

from app.core.config import Settings, VmUrlError, settings
from app.core.logger import KST
from app.main import app
from app.routers.stock_prices.repository import build_client, get_vm_client
from app.routers.stock_prices.schemas import StockPricePeriod
from app.routers.stock_prices.service import (
    first_day,
    get_now,
    subtract_months,
)
from tests.test_stocks import add_user, session

LATEST = "/api/v1/stock-prices/latest"
HISTORY = "/api/v1/stock-prices/history"
SAMSUNG, HYNIX = "005930", "000660"
UNAVAILABLE = {"detail": "시세를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요."}
PERIODS = ["1d", "1w", "1m", "3m", "1y"]

SELECTION = (
    r'(\w+)_over_time\((\w+)(?:\{code=~"([^"]*)"\})?\[(\d+)([sd])\]'
    r"(?: offset (\d+)s)?\)"
)
FUNCTIONS: dict[str, Callable[[list[tuple[float, float]]], float]] = {
    "last": lambda s: s[-1][1],
    "tlast": lambda s: s[-1][0],
    "tfirst": lambda s: s[0][0],
    "max": lambda s: max(v for _, v in s),
    "min": lambda s: min(v for _, v in s),
    "count": len,
}
AGGREGATES = {"max": max, "min": min, "sum": sum}


def kst(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=KST)


class FakeVM:
    """저장소가 쓰는 쿼리만 이해하는 가짜 VM. 구간은 (T-간격, T]이고 빈 지점은 뺀다."""

    def __init__(self) -> None:
        # (지표, 코드, 이름) -> [(유닉스 시각, 값)]
        self.samples: dict[tuple[str, str, str], list[tuple[float, float]]] = (
            defaultdict(list)
        )
        self.requests: list[httpx.Request] = []
        self.forms: list[dict[str, str]] = []
        # 값이 있으면 이 함수가 대신 답한다 (장애 흉내).
        self.override: Callable[[httpx.Request], httpx.Response] | None = None
        self.delay: float = 0

    def add(self, code, at, price, rate=None, name="이름") -> None:
        """at은 KST 시각 문자열이나 datetime"""
        ts = (kst(at) if isinstance(at, str) else at).timestamp()
        self.samples["kr_stock_price", code, name].append((ts, price))
        if rate is not None:
            self.samples["kr_stock_change_rate", code, name].append((ts, rate))

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        form = dict(parse_qsl(request.content.decode()))
        self.forms.append(form)
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.override:
            return self.override(request)
        if request.url.path == "/api/v1/query_range":
            result = self.query_range(form)
        else:
            assert request.url.path == "/api/v1/query"
            result = self.query(form["query"], float(form["time"]))
        return httpx.Response(
            200, json={"status": "success", "data": {"result": result}}
        )

    def select(self, match: re.Match, at: float) -> dict[tuple[str, str], float]:
        func, metric, codes, size, unit, offset = match.groups()
        end = at - int(offset or 0)
        start = end - int(size) * (86400 if unit == "d" else 1)
        found = {}
        for (m, code, name), samples in self.samples.items():
            if m != metric or (codes and code not in codes.split("|")):
                continue
            window = sorted(s for s in samples if start < s[0] <= end)
            if window:
                found[code, name] = FUNCTIONS[func](window)
        return found

    def query_range(self, form: dict[str, str]) -> list[dict]:
        match = re.fullmatch(SELECTION, form["query"])
        assert match, form["query"]
        series = defaultdict(list)
        step = int(form["step"].removesuffix("s"))
        for t in range(int(form["start"]), int(form["end"]) + 1, step):
            for key, value in self.select(match, t).items():
                series[key].append([t, str(value)])
        return [
            {"metric": {"code": code, "name": name}, "values": values}
            for (code, name), values in series.items()
        ]

    def query(self, query: str, at: float) -> list[dict]:
        if match := re.fullmatch(rf"max\({SELECTION}\)", query):
            found = self.select(match, at)
            value = max(found.values(), default=None)
            return [] if value is None else [{"metric": {}, "value": [at, str(value)]}]
        assert query.startswith("union(")
        result = []
        pattern = (
            rf"label_set\((?:(\w+)\()?({SELECTION})(?:\) by \(code\))?, "
            r'"stat", "(\w+)"\)'
        )
        for part in re.finditer(pattern, query):
            aggregate, stat = part[1], part.groups()[-1]
            found = self.select(re.fullmatch(SELECTION, part[2]), at)
            if aggregate:
                groups = defaultdict(list)
                for (code, _), value in found.items():
                    groups[code].append(value)
                rows = [
                    ({"code": c}, AGGREGATES[aggregate](v)) for c, v in groups.items()
                ]
            else:
                rows = [({"code": c, "name": n}, v) for (c, n), v in found.items()]
            result += [
                {"metric": {**labels, "stat": stat}, "value": [at, str(value)]}
                for labels, value in rows
            ]
        return result


@pytest.fixture
def vm(client) -> FakeVM:
    fake = FakeVM()

    async def fake_client():
        async with build_client(httpx.MockTransport(fake)) as vm_client:
            yield vm_client

    app.dependency_overrides[get_vm_client] = fake_client
    set_now("2026-12-23T14:20:30")  # 수요일 장 중
    return fake


def set_now(text: str) -> None:
    app.dependency_overrides[get_now] = lambda: kst(text)


def watch(db, user_id, *codes) -> None:
    for i, code in enumerate(codes):
        db.watchlist_stocks.insert_one(
            {
                "user_id": user_id,
                "code": code,
                "name": code,
                "created_at": kst("2026-01-01T00:00:00") + timedelta(seconds=i),
            }
        )


@pytest.fixture
def user(client, db, vm) -> ObjectId:
    user_id = add_user(db)
    client.headers.update(session(user_id))
    watch(db, user_id, SAMSUNG, HYNIX)
    return user_id


def history(client, period, *codes) -> dict:
    response = client.get(HISTORY, params={"codes": codes, "period": period})
    assert response.status_code == 200, response.text
    body = response.json()
    assert [s["code"] for s in body["series"]] == list(dict.fromkeys(codes))
    assert len(body["times"]) <= 500
    assert body["times"] == sorted(set(body["times"]))
    assert all(len(s["prices"]) == len(body["times"]) for s in body["series"])
    return body


def short(times) -> list[str]:
    """'12-23 09:01' 형태. 모두 KST인지도 확인한다."""
    assert all(t.endswith("+09:00") for t in times)
    return [t[5:16].replace("T", " ") for t in times]


# ---- 접근 제한과 검증 ----


@pytest.mark.parametrize("url", [LATEST, HISTORY, f"{HISTORY}?codes=005930&period=1w"])
def test_requires_session(client, db, vm, url):
    response = client.get(url)
    assert response.status_code == 401
    assert response.json() == {"detail": "로그인이 필요합니다."}
    assert vm.requests == []


def test_disabled_user(client, db, vm):
    client.headers.update(session(add_user(db, status="disabled")))
    assert client.get(LATEST).status_code == 401
    assert vm.requests == []


def test_not_in_own_watchlist(client, db, vm, user):
    """남의 관심 종목이나 섞인 요청도 404이고 VM을 부르지 않는다."""
    watch(db, add_user(db), "035720")
    for codes in (["035720"], [SAMSUNG, "035720"]):
        response = client.get(HISTORY, params={"codes": codes, "period": "1w"})
        assert response.status_code == 404
        assert response.json() == {"detail": "관심 주식에 등록되지 않은 종목입니다."}
    assert vm.requests == []


@pytest.mark.parametrize(
    "params",
    [
        {"period": "1w"},
        {"codes": [SAMSUNG]},
        {"codes": [SAMSUNG], "period": "2w"},
        {"codes": [SAMSUNG] * 5, "period": "1w"},
        {"codes": ["00593"], "period": "1w"},
        {"codes": ["0059300000"], "period": "1w"},
        {"codes": ["00593a"], "period": "1w"},
        {"codes": ["005930\n"], "period": "1w"},
        {"codes": ['005930"}'], "period": "1w"},
        {"codes": [""], "period": "1w"},
    ],
)
def test_invalid_request(client, vm, user, params):
    assert client.get(HISTORY, params=params).status_code == 422
    assert vm.requests == []


def test_same_code_twice_is_one(client, vm, user):
    vm.add(SAMSUNG, "2026-12-23T10:00:00", 100)
    body = history(client, "1w", SAMSUNG, SAMSUNG)
    assert len(body["series"]) == 1


# ---- 최근 시세 ----


def test_latest(client, vm, user):
    vm.add(SAMSUNG, "2026-12-23T14:19:40", 70100, 1.1)
    vm.add(SAMSUNG, "2026-12-23T14:20:11.482", 70200, 1.23)

    response = client.get(LATEST)

    assert response.status_code == 200
    body = response.json()
    assert datetime.fromisoformat(body["as_of"]) == kst("2026-12-23T14:20:11.482")
    assert body["as_of"].endswith("+09:00")
    assert body == {
        "as_of": body["as_of"],
        "delayed": False,
        "items": [
            {
                "code": SAMSUNG,
                "price": 70200,
                "change_rate": 1.23,
                "collected_at": body["as_of"],
            },
            {"code": HYNIX, "price": None, "change_rate": None, "collected_at": None},
        ],
    }
    assert {f["nocache"] for f in vm.forms} == {"1"}
    assert {f["timeout"] for f in vm.forms} == {"5s"}
    assert all(r.method == "POST" and not r.url.query for r in vm.requests)


def test_latest_empty_watchlist(client, db, vm):
    client.headers.update(session(add_user(db)))
    body = client.get(LATEST).json()
    assert body == {"as_of": None, "delayed": False, "items": []}
    assert vm.requests == []


def test_latest_code_of_other_format(client, db, vm):
    """형식이 다른 코드는 쿼리에 넣지 않고, code가 null인 항목은 뺀다."""
    user_id = add_user(db)
    client.headers.update(session(user_id))
    watch(db, user_id, 'a"b', None)
    body = client.get(LATEST).json()
    assert [(i["code"], i["price"]) for i in body["items"]] == [('a"b', None)]
    assert vm.requests == []


def test_latest_merges_renamed_series(client, vm, user):
    """이름이 바뀐 종목은 더 비싼 옛 값이 아니라 늦게 수집된 값을 쓴다."""
    vm.add(SAMSUNG, "2026-12-22T15:29:50", 90000, 9.9, name="새 이름")
    vm.add(SAMSUNG, "2026-12-21T15:29:50", 95000, 5.5, name="옛 이름")
    items = client.get(LATEST).json()["items"]
    assert [i["code"] for i in items] == [SAMSUNG, HYNIX]
    assert (items[0]["price"], items[0]["change_rate"]) == (90000, 9.9)


def test_latest_rate_of_other_time_is_null(client, vm, user):
    vm.add(SAMSUNG, "2026-12-23T14:19:40", 70100, 1.1)
    vm.add(SAMSUNG, "2026-12-23T14:20:10", 70200)
    item = client.get(LATEST).json()["items"][0]
    assert (item["price"], item["change_rate"]) == (70200, None)


def test_latest_looks_back_400_days(client, vm, user):
    """14일 안에 값이 없는 종목만 400일 구간으로 다시 찾는다."""
    vm.add(SAMSUNG, "2026-12-23T14:20:00", 70200, 1.0)
    vm.add(HYNIX, "2026-02-02T15:00:00", 500, 2.0)
    body = client.get(LATEST).json()
    assert body["items"][1]["price"] == 500
    assert body["items"][1]["collected_at"].startswith("2026-02-02T15:00:00")
    retry = [f["query"] for f in vm.forms if f"[{400 * 86400}s]" in f["query"]]
    assert len(retry) == 1
    assert HYNIX in retry[0]
    assert SAMSUNG not in retry[0]


def test_latest_splits_codes(client, db, vm):
    user_id = add_user(db)
    client.headers.update(session(user_id))
    codes = [f"{i:06d}" for i in range(150)]
    watch(db, user_id, *codes)
    for i, code in enumerate(codes):
        vm.add(code, "2026-12-23T14:20:00", i + 1)
    items = client.get(LATEST).json()["items"]
    assert [i["price"] for i in items] == list(range(1, 151))
    assert len(vm.requests) == 3  # 묶음 2회와 지연 확인 1회


@pytest.mark.parametrize(
    ("now", "last", "delayed"),
    [
        ("2026-12-23T14:20:30", "2026-12-23T14:15:30", False),  # 꼭 5분
        ("2026-12-23T14:20:30", "2026-12-23T14:15:29", True),
        ("2026-12-23T09:04:59", "2026-12-23T08:50:00", False),  # 시작 5분 전
        ("2026-12-23T09:05:00", "2026-12-23T08:50:00", True),
        ("2026-12-23T15:29:59", "2026-12-23T15:00:00", True),
        ("2026-12-23T15:30:00", "2026-12-23T15:00:00", False),  # 장 종료
        ("2026-12-26T11:00:00", "2026-12-26T10:00:00", False),  # 토요일
        ("2026-12-25T11:00:00", "2026-12-24T15:29:50", False),  # 평일 휴장일
    ],
)
def test_delayed(client, vm, user, now, last, delayed):
    set_now(now)
    vm.add(SAMSUNG, last, 100, 1.0)
    body = client.get(LATEST).json()
    assert body["items"][0]["price"] == 100
    assert body["delayed"] is delayed


def test_delayed_looks_at_all_stocks(client, vm, user):
    """내 종목의 수집이 끝났어도 다른 종목이 수집되고 있으면 지연이 아니다."""
    vm.add(SAMSUNG, "2026-12-23T10:00:00", 100)
    vm.add("035720", "2026-12-23T14:20:20", 100)
    assert client.get(LATEST).json()["delayed"] is False


def test_not_delayed_without_own_price(client, vm, user):
    vm.add("035720", "2026-12-23T10:00:00", 100)
    body = client.get(LATEST).json()
    assert (body["as_of"], body["delayed"]) == (None, False)


# ---- 기간별 시세: 시각 축 ----


def test_history_1d_in_progress(client, vm, user):
    """장 중의 1분 축. 누락은 null, 마지막 칸은 마지막 수집 시각까지."""
    set_now("2026-12-23T09:03:45")
    vm.add(SAMSUNG, "2026-12-22T15:00:00", 99999)  # 전날은 1d에 없다
    vm.add(SAMSUNG, "2026-12-23T09:00:02.310", 69900)
    vm.add(SAMSUNG, "2026-12-23T09:00:40", 70000)
    vm.add(SAMSUNG, "2026-12-23T09:01:30", 70100)
    vm.add(SAMSUNG, "2026-12-23T09:03:41.120", 70200)

    body = history(client, "1d", SAMSUNG, HYNIX)

    assert [datetime.fromisoformat(t) for t in body["times"]] == [
        kst("2026-12-23T09:01:00"),
        kst("2026-12-23T09:02:00"),
        kst("2026-12-23T09:03:00"),
        kst("2026-12-23T09:03:41.120"),
    ]
    samsung, hynix = body["series"]
    assert samsung["prices"] == [70000, 70100, None, 70200]
    assert samsung["first_at"] == "2026-12-23T09:00:02.310000+09:00"
    assert samsung["last_at"] == body["times"][-1]
    assert (samsung["high"], samsung["low"]) == (70200, 69900)
    assert samsung["partial"] is False
    assert hynix == {
        "code": HYNIX,
        "prices": [None] * 4,
        "first_at": None,
        "last_at": None,
        "high": None,
        "low": None,
        "partial": False,
    }


def test_history_1d_uses_last_trading_day(client, vm, user):
    """휴장일에는 요청한 종목의 최근 거래일을 보여준다."""
    set_now("2026-12-27T12:00:00")
    vm.add(SAMSUNG, "2026-12-24T15:29:50", 100)
    vm.add(SAMSUNG, "2026-12-24T15:30:05", 101)  # 장 종료를 넘긴 표본
    vm.add("035720", "2026-12-26T10:00:00", 1)  # 요청하지 않은 종목
    body = history(client, "1d", SAMSUNG)
    # 유일한 칸이 축의 마지막 칸이라 수집 시각까지만 나온다.
    assert body["times"] == ["2026-12-24T15:29:50+09:00"]
    series = body["series"][0]
    assert series["prices"] == [100]
    assert (series["high"], series["last_at"]) == (101, "2026-12-24T15:30:05+09:00")


def test_history_1d_looks_back_400_days(client, vm, user):
    vm.add(SAMSUNG, "2026-03-02T10:00:00", 100)
    assert short(history(client, "1d", SAMSUNG)["times"]) == ["03-02 10:00"]


@pytest.mark.parametrize("period", PERIODS)
def test_history_without_data(client, vm, user, period):
    body = history(client, period, SAMSUNG)
    assert (body["period"], body["times"]) == (period, [])
    assert body["series"][0]["prices"] == []
    assert body["series"][0]["partial"] is False


def test_history_folds_closed_days(client, vm, user):
    """금요일과 월요일이 이어지고, 평일 휴장일도 접힌다. 장 중 누락은 남는다."""
    set_now("2026-12-28T09:25:00")  # 월요일
    vm.add(SAMSUNG, "2026-12-24T15:05:00", 1)
    vm.add(SAMSUNG, "2026-12-24T15:25:00", 2)
    vm.add(SAMSUNG, "2026-12-28T09:15:00", 3)
    body = history(client, "1w", SAMSUNG)
    assert short(body["times"]) == [
        "12-24 15:10",
        "12-24 15:20",
        "12-24 15:30",
        "12-28 09:10",
        "12-28 09:15",
    ]
    assert body["series"][0]["prices"] == [1, None, 2, None, 3]


def test_history_common_axis(client, vm, user):
    """수집 시작일이 다른 두 종목이 같은 시각 축을 쓴다."""
    vm.add(SAMSUNG, "2026-12-21T15:25:00", 1)
    vm.add(SAMSUNG, "2026-12-22T09:05:00", 2)
    vm.add(HYNIX, "2026-12-22T09:05:30", 20)
    vm.add(HYNIX, "2026-12-22T09:15:00", 21)
    body = history(client, "1w", HYNIX, SAMSUNG)
    assert short(body["times"]) == ["12-21 15:30", "12-22 09:10", "12-22 09:15"]
    assert body["series"][0]["prices"] == [None, 20, 21]
    assert body["series"][1]["prices"] == [1, 2, None]


def test_history_merges_renamed_series(client, vm, user):
    """한 칸에 두 이름의 값이 있으면 늦게 수집된 값을 쓴다."""
    vm.add(SAMSUNG, "2026-12-22T09:05:00", 10, name="새 이름")
    vm.add(SAMSUNG, "2026-12-22T09:02:00", 99, name="옛 이름")
    vm.add(SAMSUNG, "2026-12-21T15:25:00", 98, name="옛 이름")
    body = history(client, "1w", SAMSUNG)
    series = body["series"][0]
    assert series["prices"] == [98, 10]
    assert (series["high"], series["low"]) == (99, 10)
    assert series["first_at"].startswith("2026-12-21T15:25:00")
    assert series["last_at"].startswith("2026-12-22T09:05:00")


def test_history_1h_last_slot_is_market_close(client, vm, user):
    vm.add(SAMSUNG, "2026-12-22T14:30:00", 1)
    vm.add(SAMSUNG, "2026-12-22T15:29:50", 2)
    vm.add(SAMSUNG, "2026-12-23T09:30:00", 3)
    vm.add(SAMSUNG, "2026-12-23T14:20:00", 4)
    body = history(client, "1m", SAMSUNG)
    assert short(body["times"]) == [
        "12-22 15:00",
        "12-22 15:30",
        "12-23 10:00",
        "12-23 11:00",
        "12-23 12:00",
        "12-23 13:00",
        "12-23 14:00",
        "12-23 14:20",
    ]
    assert body["series"][0]["prices"] == [1, 2, 3, None, None, None, None, 4]


@pytest.mark.parametrize("period", ["3m", "1y"])
def test_history_daily(client, vm, user, period):
    """하루의 마지막 값이고, 시각은 종목 중 가장 늦은 수집 시각이다."""
    vm.add(SAMSUNG, "2026-12-21T09:00:10", 1)
    vm.add(SAMSUNG, "2026-12-21T15:29:40", 2)
    vm.add(HYNIX, "2026-12-21T15:29:50", 20)
    vm.add(SAMSUNG, "2026-12-23T14:20:00", 3)
    body = history(client, period, SAMSUNG, HYNIX)
    assert body["times"] == ["2026-12-21T15:29:50+09:00", "2026-12-23T14:20:00+09:00"]
    assert [s["prices"] for s in body["series"]] == [[2, 3], [20, None]]
    # 칸의 경계는 KST 0시다.
    form = next(f for f in vm.forms if "step" in f)
    assert datetime.fromtimestamp(int(form["end"]), KST) == kst("2026-12-24T00:00:00")


@pytest.mark.parametrize("period", PERIODS)
def test_history_point_limit(client, vm, user, monkeypatch, period):
    """설정이 허용하는 가장 긴 장에서 매일 자료가 있어도 500지점을 넘지 않는다."""
    monkeypatch.setattr(settings, "stock_market_close", kst("2026-01-01T17:20").time())
    set_now("2026-12-23T18:00:00")
    for i in range(400):
        day = date(2026, 12, 23) - timedelta(days=i)
        for clock in ("09:00:30", "17:19:30"):
            vm.add(SAMSUNG, f"{day}T{clock}", 100)
    times = history(client, period, SAMSUNG)["times"]
    expected = {"1d": 500, "1w": 7 * 50, "1m": 30 * 9, "3m": 91, "1y": 365}
    assert len(times) == expected[period]


# ---- partial ----


@pytest.mark.parametrize(
    ("first", "partial"),
    [("2026-12-23T09:05:00", False), ("2026-12-23T09:05:00.001", True)],
)
def test_partial_1d(client, vm, user, first, partial):
    vm.add(SAMSUNG, "2026-12-22T10:00:00", 1)
    vm.add(SAMSUNG, first, 1)
    assert history(client, "1d", SAMSUNG)["series"][0]["partial"] is partial


@pytest.mark.parametrize(
    ("samples", "partial"),
    [
        (["2026-12-17T15:00:00"], False),  # 시작일 당일
        (["2026-12-18T09:00:00"], True),  # 하루 늦고 그 전 자료 없음
        (["2026-12-07T00:00:01", "2026-12-18T09:00:00"], False),  # 전 10일 안
        (["2026-12-06T23:59:59", "2026-12-18T09:00:00"], True),  # 10일보다 오래됨
        (["2026-12-10T10:00:00"], False),  # 기간 안에 자료 없음
    ],
)
def test_partial_1w(client, vm, user, samples, partial):
    for at in samples:
        vm.add(SAMSUNG, at, 1)
    assert history(client, "1w", SAMSUNG)["series"][0]["partial"] is partial


# ---- 기준일 (#83) ----


def history_at(client, vm, period, base_date=None) -> tuple[dict, list[dict]]:
    """응답과 VM 요청. 함께 보내는 호출은 순서가 바뀔 수 있어 정렬한다."""
    vm.forms.clear()
    params = {"codes": [SAMSUNG], "period": period}
    if base_date is not None:
        params["base_date"] = base_date
    response = client.get(HISTORY, params=params)
    assert response.status_code == 200, response.text
    return response.json(), sorted(vm.forms, key=lambda f: sorted(f.items()))


def add_weekdays(vm, first: date, last: date) -> None:
    """평일마다 10시와 15시의 표본을 넣는다. 가격은 월일이다 (12/16이면 1216)."""
    for i in range((last - first).days + 1):
        day = first + timedelta(days=i)
        if day.weekday() < 5:
            for clock in ("10:00:00", "15:00:00"):
                vm.add(SAMSUNG, f"{day}T{clock}", day.month * 100 + day.day)


@pytest.mark.parametrize(
    "now",
    [
        "2026-12-23T14:20:30.500",
        "2026-12-27T12:00:00",  # 휴장일
    ],
)
@pytest.mark.parametrize("period", PERIODS)
def test_base_date_today_is_same_as_none(client, vm, user, period, now):
    set_now(now)
    add_weekdays(vm, date(2026, 12, 1), date(2026, 12, 22))
    vm.add(SAMSUNG, "2026-12-23T14:20:10", 100)
    expected = history_at(client, vm, period)
    assert expected[0]["times"]
    assert history_at(client, vm, period, now[:10]) == expected
    # 최근 거래일은 자정이 아니라 지금(초 단위 올림)까지에서 찾는다.
    if period == "1d":
        asked = [f["time"] for f in expected[1] if f["query"].startswith("max(")]
        assert asked == [str(math.ceil(kst(now).timestamp()))]


@pytest.mark.parametrize(
    ("period", "first"),
    [
        ("1d", "2026-12-16"),
        ("1w", "2026-12-10"),
        ("1m", "2026-11-17"),
        ("3m", "2026-09-17"),
        ("1y", "2025-12-17"),
    ],
)
def test_base_date_range(client, vm, user, period, first):
    """시작일이 맞고, 기준일 다음 날 0시 이후를 조회하지 않는다."""
    vm.add(SAMSUNG, "2026-12-16T10:00:00", 1)
    _, forms = history_at(client, vm, period, "2026-12-16")
    assert len(forms) == (4 if period == "1d" else 3)
    limit = int(kst("2026-12-17T00:00:00").timestamp())
    assert all(int(f.get("time") or f["end"]) <= limit for f in forms)
    # 통계의 구간은 시작일 0시부터 기준일이 끝날 때까지다.
    stats = next(f for f in forms if f["query"].startswith("union("))
    seconds = limit - int(kst(f"{first}T00:00:00").timestamp())
    assert int(stats["time"]) == limit
    assert f"[{seconds}s]" in stats["query"]
    # 칸의 시작도 같은 날에서 센다.
    starts = {int(f["start"]) for f in forms if "start" in f}
    step = {"1d": 60, "1w": 600, "1m": 3600}.get(period)
    clock = "09:00:00" if step else "00:00:00"
    first_slot = kst(f"{first}T{clock}").timestamp() + (step or 86400)
    assert starts == {int(first_slot)}


@pytest.mark.parametrize("period", PERIODS)
def test_base_date_excludes_next_day(client, vm, user, period):
    vm.add(SAMSUNG, "2026-12-16T10:00:00", 10)
    vm.add(SAMSUNG, "2026-12-16T15:29:50", 11)
    vm.add(SAMSUNG, "2026-12-17T09:00:10", 99)
    vm.add(SAMSUNG, "2026-12-17T10:00:00", 1)
    body, _ = history_at(client, vm, period, "2026-12-16")
    assert {t[:10] for t in body["times"]} == {"2026-12-16"}
    series = body["series"][0]
    assert series["prices"][-1] == 11
    assert not {99, 1} & set(series["prices"])
    assert (series["high"], series["low"]) == (11, 10)
    assert series["last_at"] == "2026-12-16T15:29:50+09:00"


@pytest.mark.parametrize("later", [False, True])
def test_base_date_1d_on_closed_day(client, vm, user, later):
    """토요일이면 금요일을 보여주고, 그 뒤의 표본에는 영향받지 않는다."""
    vm.add(SAMSUNG, "2026-12-18T10:00:00", 18)
    if later:
        vm.add(SAMSUNG, "2026-12-21T10:00:00", 21)
        vm.add(SAMSUNG, "2026-12-23T10:00:00", 23)
    body, _ = history_at(client, vm, "1d", "2026-12-19")
    assert short(body["times"]) == ["12-18 10:00"]
    series = body["series"][0]
    assert (series["prices"], series["high"], series["low"]) == ([18], 18, 18)


def test_base_date_1d_midnight_sample(client, vm, user):
    """다음 날 0시 정각의 표본이 있어도 기준일의 차트가 나온다."""
    vm.add(SAMSUNG, "2026-12-16T10:00:00", 16)
    vm.add(SAMSUNG, "2026-12-17T00:00:00", 17)
    body, _ = history_at(client, vm, "1d", "2026-12-16")
    assert short(body["times"]) == ["12-16 10:00"]


def test_base_date_1d_looks_back_400_days(client, vm, user):
    vm.add(SAMSUNG, "2026-03-02T10:00:00", 1)
    vm.add(SAMSUNG, "2026-12-17T10:00:00", 2)
    body, forms = history_at(client, vm, "1d", "2026-12-16")
    assert short(body["times"]) == ["03-02 10:00"]
    assert len(forms) == 5


@pytest.mark.parametrize("base_date", ["2000-01-01", "2026-12-16"])
@pytest.mark.parametrize("period", PERIODS)
def test_base_date_without_data(client, vm, user, period, base_date):
    vm.add(SAMSUNG, "2026-12-17T10:00:00", 1)
    body, _ = history_at(client, vm, period, base_date)
    assert body["times"] == []
    assert body["series"][0]["last_at"] is None


@pytest.mark.parametrize(
    "base_date",
    [
        "2026-12-24",  # 내일
        "1999-12-31",
        "2026-02-30",
        "",
        "20261216",
        "1797379200",
        "2026-12-16T00:00:00",
        "2026-12-16\n",
        "２０２６-12-16",  # 전각 숫자
    ],
)
def test_base_date_invalid(client, vm, user, base_date):
    params = {"codes": [SAMSUNG], "period": "1w", "base_date": base_date}
    response = client.get(HISTORY, params=params)
    assert response.status_code == 422
    (error,) = response.json()["detail"]
    assert error["loc"] == ["query", "base_date"]
    assert vm.requests == []


def test_base_date_today_is_kst(client, vm, user):
    """UTC로는 아직 전날이어도 KST 날짜로 판단한다."""
    set_now("2026-12-24T00:00:30")
    params = {"codes": [SAMSUNG], "period": "1w"}
    for base_date, status in (("2026-12-24", 200), ("2026-12-25", 422)):
        response = client.get(HISTORY, params=params | {"base_date": base_date})
        assert response.status_code == status


def test_base_date_check_order(client, db, vm):
    """401, 422, 404 순서로 검사하고 모두 VM을 부르지 않는다."""

    def status(base_date: str) -> int:
        params = {"codes": ["035720"], "period": "1w", "base_date": base_date}
        return client.get(HISTORY, params=params).status_code

    assert [status("2026-12-24"), status("20261216")] == [401, 401]
    client.headers.update(session(add_user(db)))
    assert [status("2026-12-24"), status("20261216")] == [422, 422]
    assert status("2026-12-16") == 404
    assert vm.requests == []


@pytest.mark.parametrize(
    ("samples", "partial"),
    [
        (["2026-12-10T15:00:00"], False),  # 기준일 범위의 시작일 당일
        (["2026-12-11T09:00:00"], True),
        (["2026-12-04T10:00:00", "2026-12-11T09:00:00"], False),  # 전 10일 안
    ],
)
def test_base_date_partial(client, vm, user, samples, partial):
    for at in samples:
        vm.add(SAMSUNG, at, 1)
    body, _ = history_at(client, vm, "1w", "2026-12-16")
    assert body["series"][0]["partial"] is partial


def test_base_date_partial_1d(client, vm, user):
    vm.add(SAMSUNG, "2026-12-15T09:00:10", 1)
    vm.add(SAMSUNG, "2026-12-16T10:00:00", 1)
    for base_date, partial in (("2026-12-15", False), ("2026-12-16", True)):
        body, _ = history_at(client, vm, "1d", base_date)
        assert body["series"][0]["partial"] is partial


def test_base_date_openapi_matches_design():
    """자동 생성되는 인자의 이름, 필수 여부, 설명이 설계 문서와 같다."""
    spec = yaml.safe_load(Path("docs/openapi.yml").read_text(encoding="utf-8"))

    def base_date(paths: dict, path: str) -> tuple:
        parameters = paths[path]["get"]["parameters"]
        (found,) = [p for p in parameters if p.get("name") == "base_date"]
        return found["in"], found["required"], found["description"].strip()

    assert base_date(app.openapi()["paths"], HISTORY) == base_date(
        spec["paths"], "/stock-prices/history"
    )


# ---- 날짜 계산 ----


@pytest.mark.parametrize(
    ("day", "months", "expected"),
    [
        (date(2026, 3, 31), 1, date(2026, 2, 28)),
        (date(2028, 3, 31), 1, date(2028, 2, 29)),
        (date(2026, 1, 15), 1, date(2025, 12, 15)),
        (date(2026, 5, 31), 3, date(2026, 2, 28)),
        (date(2028, 2, 29), 12, date(2027, 2, 28)),
        (date(2026, 12, 31), 12, date(2025, 12, 31)),
    ],
)
def test_subtract_months(day, months, expected):
    assert subtract_months(day, months) == expected


@pytest.mark.parametrize(
    ("period", "today", "expected"),
    [
        ("1w", date(2026, 12, 23), date(2026, 12, 17)),
        ("1m", date(2026, 12, 23), date(2026, 11, 24)),
        ("1m", date(2026, 3, 31), date(2026, 3, 1)),
        ("3m", date(2026, 12, 23), date(2026, 9, 24)),
        ("1y", date(2026, 12, 23), date(2025, 12, 24)),
    ],
)
def test_first_day(period, today, expected):
    assert first_day(StockPricePeriod(period), today) == expected


# ---- VM 오류 ----


def raise_connect_error(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError(f"cannot connect to {request.url}")


def raise_read_timeout(request: httpx.Request) -> httpx.Response:
    raise httpx.ReadTimeout("timed out")


VM_FAILURES = {
    "연결 실패": raise_connect_error,
    "읽기 시간 초과": raise_read_timeout,
    "계정 오류": lambda _: httpx.Response(401, text="vm-user secret-pw"),
    "쿼리 오류": lambda r: httpx.Response(422, json={"error": str(r.url)}),
    "서버 오류": lambda _: httpx.Response(500, text="vm.invalid"),
    "리다이렉트": lambda _: httpx.Response(302, headers={"location": "/login"}),
    "JSON 아님": lambda _: httpx.Response(200, text="<html>"),
    "객체 아님": lambda _: httpx.Response(200, json=[]),
    "status 오류": lambda _: httpx.Response(200, json={"status": "error"}),
    "data 없음": lambda _: httpx.Response(200, json={"status": "success"}),
}


@pytest.fixture
def vm_account(monkeypatch):
    monkeypatch.setattr(settings, "vm_username", "vm-user")
    monkeypatch.setattr(settings, "vm_password", "secret-pw")


def assert_unavailable(client, caplog):
    for url, params in (
        (LATEST, None),
        (HISTORY, {"codes": [SAMSUNG], "period": "1w"}),
        (HISTORY, {"codes": [SAMSUNG], "period": "1d"}),
    ):
        response = client.get(url, params=params)
        assert response.status_code == 503
        # 본문이 고정 문구뿐이므로 주소, 계정, 쿼리가 들어갈 수 없다.
        assert response.json() == UNAVAILABLE
        assert "retry-after" not in response.headers
    assert any(
        r.name == "app.routers.stock_prices.repository" and r.levelname == "WARNING"
        for r in caplog.records
    )


@pytest.mark.parametrize("failure", VM_FAILURES)
def test_vm_failure(client, vm, user, vm_account, caplog, failure):
    vm.override = VM_FAILURES[failure]
    assert_unavailable(client, caplog)


def vm_result(result) -> Callable[[httpx.Request], httpx.Response]:
    body = {"status": "success", "data": {"result": result}}
    return lambda _: httpx.Response(200, json=body)


LABELS = {"code": SAMSUNG, "name": "이름", "stat": "price"}


@pytest.mark.parametrize(
    "result",
    [
        None,
        {},
        "text",
        [None],
        [{"value": [1, "1"], "values": [[1, "1"]]}],  # metric 없음
        [{"metric": LABELS}],  # value, values 없음
        [{"metric": LABELS, "value": None, "values": None}],
        [{"metric": LABELS, "value": [1], "values": [[1]]}],
        [{"metric": LABELS, "value": [1, "abc"], "values": [[1, "abc"]]}],
        [{"metric": LABELS, "value": [1, None], "values": [[1, None]]}],
        [{"metric": LABELS, "value": ["x", "1"], "values": [["x", "1"]]}],
    ],
)
def test_vm_malformed_result(client, vm, user, caplog, result):
    """200과 success여도 결과 모양이 다르면 VM 오류로 본다."""
    vm.override = vm_result(result)
    assert_unavailable(client, caplog)


def test_vm_result_without_label(client, vm, user):
    vm.override = vm_result([{"metric": {"stat": "price"}, "value": [1, "1"]}])
    response = client.get(LATEST)
    assert (response.status_code, response.json()) == (503, UNAVAILABLE)


def test_vm_time_out_of_range(client, vm, user):
    vm.override = vm_result([{"metric": {}, "value": [1, "1e300"]}])
    response = client.get(HISTORY, params={"codes": [SAMSUNG], "period": "1d"})
    assert (response.status_code, response.json()) == (503, UNAVAILABLE)


def test_own_bug_is_not_hidden(client, vm, user, monkeypatch):
    """우리 코드의 오류는 503으로 바꾸지 않는다."""

    def broken(*_):
        raise KeyError("bug")

    monkeypatch.setattr("app.routers.stock_prices.service.build_axis", broken)
    vm.add(SAMSUNG, "2026-12-23T10:00:00", 1)
    with pytest.raises(KeyError, match="bug"):
        client.get(HISTORY, params={"codes": [SAMSUNG], "period": "1w"})


def test_vm_total_timeout(client, vm, user, monkeypatch, caplog):
    """호출마다가 아니라 요청 하나의 전체 시간을 제한한다."""
    monkeypatch.setattr(settings, "vm_timeout_seconds", 0.3)
    vm.delay = 0.2  # 한 번은 제한 안이지만 이어지는 두 번째 호출에서 넘는다
    for url, params in (
        (LATEST, None),
        (HISTORY, {"codes": [SAMSUNG], "period": "1d"}),
    ):
        response = client.get(url, params=params)
        assert response.status_code == 503
        assert response.json() == UNAVAILABLE
    assert "시간 초과" in caplog.text


def test_vm_basic_auth(client, vm, user, vm_account):
    client.get(LATEST)
    expected = "Basic " + base64.b64encode(b"vm-user:secret-pw").decode()
    assert {r.headers["authorization"] for r in vm.requests} == {expected}


def test_vm_without_account(client, vm, user):
    client.get(LATEST)
    assert vm.requests
    assert all("authorization" not in r.headers for r in vm.requests)


def test_non_finite_value_is_ignored(client, vm, user):
    vm.override = lambda _: httpx.Response(
        200,
        content=json.dumps(
            {
                "status": "success",
                "data": {
                    "result": [
                        {
                            "metric": {"code": SAMSUNG, "stat": "price"},
                            "value": [1, "NaN"],
                        }
                    ]
                },
            }
        ),
    )
    set_now("2026-12-23T20:00:00")
    assert client.get(LATEST).json()["as_of"] is None


# ---- 설정 ----


def test_settings_defaults_and_url():
    config = Settings(_env_file=None, vm_url="http://vm:8428/")
    assert config.vm_url == "http://vm:8428"
    assert config.stock_market_open.isoformat("minutes") == "09:00"
    assert config.stock_market_close.isoformat("minutes") == "15:30"


@pytest.mark.parametrize(
    "url",
    [
        "http://vm-user:secret-pw@vm:8428",
        "http://secret-pw@vm:8428",
        "vm-user:secret-pw@vm:8428",
    ],
)
# 다른 설정에도 오류가 있으면 pydantic이 입력 전체를 메시지에 넣을 수 있다.
@pytest.mark.parametrize("missing", [None, "JWT_SECRET_KEY", "GOOGLE_CLIENT_ID"])
def test_settings_rejects_account_in_url(monkeypatch, url, missing):
    monkeypatch.setenv("VM_URL", url)
    if missing:
        monkeypatch.delenv(missing)
    with pytest.raises(VmUrlError) as error:
        Settings(_env_file=None)
    printed = "".join(traceback.format_exception(error.value))
    assert "VM_USERNAME" in printed
    assert "secret-pw" not in printed
    assert "vm-user" not in printed


@pytest.mark.parametrize(
    ("opening", "closing", "valid"),
    [
        ("09:00", "17:20", True),  # 꼭 500분
        ("09:00", "17:21", False),
        ("09:00", "09:00", False),
        ("15:30", "09:00", False),
        ("09:00+09:00", "15:30", False),
        ("아홉시", "15:30", False),
    ],
)
def test_settings_market_hours(opening, closing, valid):
    values = {"stock_market_open": opening, "stock_market_close": closing}
    if valid:
        Settings(_env_file=None, **values)
    else:
        with pytest.raises(ValidationError):
            Settings(_env_file=None, **values)


@pytest.mark.parametrize("seconds", [0, -1])
def test_settings_timeout(seconds):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, vm_timeout_seconds=seconds)
