"""채팅 워커의 내부 인증 (#94). 설계는 docs/mcp.md 11장"""

import asyncio
import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import httpx
import httpx2
import pytest
from bson import ObjectId

from app.core.config import settings
from app.core.security import create_access_token
from app.main import app
from app.routers.mcp import client as mcp_client
from app.routers.mcp import internal_auth, rate_limit, tools
from app.routers.mcp.client import McpClientError, ToolReply
from app.routers.stock_prices.repository import build_client
from tests.test_mcp import (
    HYNIX,
    KAKAO,
    NO_KEY,
    SAMSUNG,
    URL,
    SummaryVM,
    add_key,
    call,
    rpc,
    watch,
)
from tests.test_stock_prices import kst
from tests.test_stocks import add_user

HEADER = internal_auth.INTERNAL_HEADER
META = "coopsense/result"


@pytest.fixture
def vm(client, monkeypatch) -> SummaryVM:
    fake = SummaryVM()
    fake.now = kst("2026-12-29T16:00:00")
    monkeypatch.setattr(
        tools, "build_client", lambda: build_client(httpx.MockTransport(fake))
    )
    monkeypatch.setattr(tools, "get_now", lambda: fake.now)
    monkeypatch.setattr(settings, "chat_stock_enabled", True)
    monkeypatch.setattr(
        settings, "mcp_internal_url", "http://127.0.0.1:8000/api/v1/mcp"
    )
    rate_limit.calls.clear()
    internal_auth._tokens.clear()
    return fake


@pytest.fixture
def user(db, vm) -> ObjectId:
    user_id = add_user(db)
    watch(db, user_id, SAMSUNG, HYNIX)
    return user_id


@pytest.fixture
def sent(monkeypatch) -> list[httpx2.Request]:
    """MCP 클라이언트를 앱에 바로 잇고, 보낸 HTTP 요청을 기록한다."""
    requests = []

    def build(token):
        class Recorder(httpx2.ASGITransport):
            async def handle_async_request(self, request):
                requests.append(request)
                return await super().handle_async_request(request)

        return httpx2.AsyncClient(
            headers={HEADER: token}, transport=Recorder(app, raise_app_exceptions=False)
        )

    monkeypatch.setattr(mcp_client, "build_http_client", build)
    return requests


def post(client, headers, host="127.0.0.1", method="tools/call"):
    """host에서 온 것으로 보이는 요청을 앱에 보낸다."""

    async def send():
        transport = httpx.ASGITransport(app, client=(host, 1234))
        async with httpx.AsyncClient(
            transport=transport, base_url="http://localhost:8000"
        ) as http:
            return await http.post(
                URL,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": method,
                    "params": {"name": tools.WATCHLIST_PRICES, "arguments": {}},
                },
                headers={"Accept": "application/json, text/event-stream", **headers},
            )

    return client.portal.call(send)


def assert_rejected(response, vm):
    assert (response.status_code, response.json()) == (401, {"detail": NO_KEY})
    assert vm.requests == []


# ---- 거절 ----


def test_valid_once(client, vm, user):
    with internal_auth.issue(user) as token:
        response = post(client, {HEADER: token})
        assert response.status_code == 200
        [content] = response.json()["result"]["content"]
        codes = [s["code"] for s in json.loads(content["text"])["stocks"]]
        assert codes == [SAMSUNG, HYNIX]
        vm.requests.clear()
        assert_rejected(post(client, {HEADER: token}), vm)


def test_rejected_values(client, vm, user, monkeypatch):
    for value in ("none", "", create_access_token(str(user))):
        assert_rejected(post(client, {HEADER: value}), vm)
    now = 1000.0
    monkeypatch.setattr(internal_auth, "monotonic", lambda: now)
    with internal_auth.issue(user) as token:
        now += internal_auth.LIFETIME_SECONDS
        assert_rejected(post(client, {HEADER: token}), vm)


@pytest.mark.parametrize("host", ["10.0.0.5", "172.18.0.1", "testclient", "::2"])
def test_other_hosts(client, vm, user, host):
    """외부 요청은 값이 유효해도 거절하고, 값을 지우지도 않는다."""
    with internal_auth.issue(user) as token:
        assert_rejected(post(client, {HEADER: token}, host=host), vm)
        assert post(client, {HEADER: token}).status_code == 200


@pytest.mark.parametrize("name", internal_auth.PROXY_HEADERS)
def test_proxy_headers(client, vm, user, name):
    with internal_auth.issue(user) as token:
        assert_rejected(post(client, {HEADER: token, name: "127.0.0.1"}), vm)
        assert_rejected(post(client, {HEADER: token, name.lower(): ""}), vm)
        assert post(client, {HEADER: token}).status_code == 200


def test_other_apis(client, vm, user):
    with internal_auth.issue(user) as token:
        for method, url in (
            ("GET", "/api/v1/watchlist/stocks"),
            ("GET", "/api/v1/chat/messages"),
            ("POST", "/api/v1/auth/refresh"),
        ):
            for headers in (
                {HEADER: token},
                {"cookie": f"access_token={token}; refresh_token={token}"},
            ):
                headers["origin"] = "http://localhost:3000"
                assert client.request(method, url, headers=headers).status_code == 401


@pytest.mark.parametrize("key", ["cs_live_wrong", ""])
def test_api_key_first(client, vm, user, key):
    """X-API-Key가 있으면 틀렸거나 비었어도 내부 인증을 보지 않는다."""
    with internal_auth.issue(user) as token:
        response = post(client, {HEADER: token, "X-API-Key": key})
        assert response.status_code == 401
        assert len(internal_auth._tokens) == 1
    assert vm.requests == []


def test_inactive_and_missing_user(client, db, vm):
    for user_id in (add_user(db, status="disabled"), ObjectId()):
        with internal_auth.issue(user_id) as token:
            assert_rejected(post(client, {HEADER: token}), vm)


def test_disabled_setting(client, vm, user, monkeypatch):
    monkeypatch.setattr(settings, "chat_stock_enabled", False)
    with internal_auth.issue(user) as token:
        assert_rejected(post(client, {HEADER: token}), vm)


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("http://127.0.0.1:8000/api/v1/mcp", True),
        ("http://localhost/api/v1/mcp/", True),
        ("HTTP://LOCALHOST:65535/api/v1/mcp", True),
        ("", False),
        ("https://127.0.0.1:8000/api/v1/mcp", False),
        ("http://[::1]:8000/api/v1/mcp", False),
        ("http://127.0.0.2:8000/api/v1/mcp", False),
        ("http://127.0.0.1.example.com/api/v1/mcp", False),
        ("http://user@127.0.0.1:8000/api/v1/mcp", False),
        ("http://127.0.0.1:8000@example.com/api/v1/mcp", False),
        ("http://127.0.0.1:0/api/v1/mcp", False),
        ("http://127.0.0.1:65536/api/v1/mcp", False),
        ("http://127.0.0.1:8000/api/v1/mcp?a=1", False),
        ("http://127.0.0.1:8000/api/v1/mcp#a", False),
        ("http://127.0.0.1:8000/api/v1/stocks", False),
        ("http://127.0.0.1:8000/api/v1/mcp\n", False),
    ],
)
def test_internal_url(vm, monkeypatch, url, expected):
    monkeypatch.setattr(settings, "mcp_internal_url", url)
    assert internal_auth.available() is expected


# ---- 클라이언트 ----


def test_one_request_each(client, vm, user, sent):
    """도구 목록과 도구 호출은 각각 HTTP 요청 하나이고 끝나면 값이 남지 않는다."""
    specs = client.portal.call(mcp_client.list_tools, user)
    assert tuple(spec.name for spec in specs) == tools.TOOL_NAMES
    assert len(sent) == 1
    reply = client.portal.call(mcp_client.call_tool, user, tools.WATCHLIST_PRICES, {})
    assert reply.result == "ok"
    assert [s["code"] for s in reply.data["stocks"]] == [SAMSUNG, HYNIX]
    assert len(sent) == 2
    assert len({request.headers[HEADER] for request in sent}) == 2
    assert internal_auth._tokens == {}


def test_result_kinds(client, db, vm, user, sent):
    def reply(name=tools.PRICE_SUMMARY, **arguments) -> ToolReply:
        return client.portal.call(mcp_client.call_tool, user, name, arguments)

    assert reply().result == "invalid_argument"
    assert "codes가" in reply().text
    assert reply(codes=[KAKAO], period="1w").result == "not_in_watchlist"
    assert reply("none").result == "unknown_tool"
    assert vm.requests == []
    vm.override = lambda request: httpx.Response(500)
    assert reply(codes=[SAMSUNG], period="1w").result == "unavailable"

    def broken(request):
        raise RuntimeError

    vm.override = broken
    assert reply(codes=[SAMSUNG], period="1w").result == "internal_error"
    assert internal_auth._tokens == {}

    # API 키 호출에는 종류가 없다.
    vm.override = None
    add_key(db, user)
    for name in (tools.WATCHLIST_PRICES, "none"):
        response = rpc(client, "tools/call", {"name": name, "arguments": {}})
        assert META not in response.text


def test_client_errors(client, vm, user, sent, monkeypatch):
    with pytest.raises(McpClientError) as error:
        client.portal.call(mcp_client.list_tools, ObjectId())
    assert "http" not in str(error.value)
    assert len(sent) == 1  # 401은 다시 시도하지 않는다.

    monkeypatch.setattr(mcp_client, "REQUEST_SECONDS", 0.2)
    vm.delay = 5
    reply = client.portal.call(mcp_client.call_tool, user, tools.WATCHLIST_PRICES, {})
    assert reply == ToolReply("timeout")
    assert internal_auth._tokens == {}


def test_cancel_removes_token(client, vm, user, sent):
    vm.delay = 5

    async def cancel():
        task = asyncio.create_task(
            mcp_client.call_tool(user, tools.WATCHLIST_PRICES, {})
        )
        while not vm.requests:
            await asyncio.sleep(0.01)
        task.cancel()
        [result] = await asyncio.gather(task, return_exceptions=True)
        return result

    assert isinstance(client.portal.call(cancel), asyncio.CancelledError)
    assert internal_auth._tokens == {}


def test_http_client(vm, monkeypatch):
    """프록시 설정을 쓰지 않고 리다이렉트를 따라가지 않는다."""
    monkeypatch.setenv("HTTP_PROXY", "http://proxy.invalid:1")
    http = mcp_client.build_http_client("value")
    assert http.headers[HEADER] == "value"
    assert http.max_redirects == 0
    assert http.trust_env is False


def test_redirect_is_not_followed(vm, monkeypatch):
    """307을 받아도 인증 값을 다른 주소로 보내지 않는다. 실제 HTTP로 확인한다."""
    paths = []

    class Redirect(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            paths.append(self.path)
            self.send_response(307)
            self.send_header("Location", "/other")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *args):
            pass

    with HTTPServer(("127.0.0.1", 0), Redirect) as http:
        threading.Thread(target=http.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{http.server_port}/api/v1/mcp"
        monkeypatch.setattr(settings, "mcp_internal_url", url)
        with pytest.raises(McpClientError):
            asyncio.run(mcp_client.list_tools(ObjectId()))
        http.shutdown()
    assert paths == ["/api/v1/mcp"]
    assert internal_auth._tokens == {}


# ---- 호출 제한과 로그 ----


def test_rate_limit(client, db, vm, user, sent):
    add_key(db, user)
    for _ in range(tools.CHAT_PER_MINUTE):
        reply = client.portal.call(mcp_client.call_tool, user, "none", {})
        assert reply.result == "unknown_tool"
    reply = client.portal.call(mcp_client.call_tool, user, tools.WATCHLIST_PRICES, {})
    assert reply.result == "rate_limited"
    assert vm.requests == []

    key = db.api_keys.find_one({"user_id": user})
    assert "last_used_at" not in key
    assert str(key["_id"]) not in rate_limit.calls
    _, is_error = call(client, tools.WATCHLIST_PRICES)
    assert not is_error


def test_logs(client, vm, user, sent, caplog):
    caplog.set_level(logging.DEBUG, logger="app")
    client.portal.call(mcp_client.call_tool, user, tools.WATCHLIST_PRICES, {})
    [line] = [m for m in caplog.messages if m.startswith("MCP 도구 호출")]
    assert line.startswith(
        f"MCP 도구 호출: tool=get_watchlist_prices user_id={user} via=chat "
        "result=ok ms="
    )
    assert sent[0].headers[HEADER] not in caplog.text
