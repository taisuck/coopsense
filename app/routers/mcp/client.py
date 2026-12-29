"""채팅 워커가 자기 API의 MCP를 부르는 클라이언트. 설계는 docs/chat-stock.md 6장

SDK와 httpx2의 타입과 예외는 이 파일 밖으로 나가지 않는다.
"""

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from time import monotonic
from typing import Any

import httpx2
import mcp_types as types
from beanie import PydanticObjectId
from mcp.client.client import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.shared.exceptions import ConnectionClosedError
from mcp_types.version import LATEST_MODERN_VERSION

from app.core.config import settings
from app.routers.mcp import internal_auth
from app.routers.mcp.tools import RESULT_META

# 요청 하나의 제한 시간. 접속을 다시 시도할 때마다 새로 센다.
REQUEST_SECONDS = 10
# 처음 시도부터 이 시간이 지나면 접속을 포기한다. 앱이 시작할 때 포트가 늦게 열리는 동안을 넘긴다.
RETRY_SECONDS = 10
RETRY_INTERVAL_SECONDS = 0.5


class McpClientError(Exception):
    """접속 실패, 인증 거절, 해석할 수 없는 응답. 문구에는 원인의 종류만 넣는다."""


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    input_schema: dict[str, Any]


@dataclass(frozen=True)
class ToolReply:
    """result는 docs/mcp.md 6장의 '결과' 값이고, 10초를 넘으면 timeout이다."""

    result: str
    # 도구 오류의 문구
    text: str = ""
    # result가 ok일 때의 내용
    data: dict[str, Any] = field(default_factory=dict)


def build_http_client(token: str) -> httpx2.AsyncClient:
    """테스트에서 바꿔 끼운다."""
    return httpx2.AsyncClient(
        headers={internal_auth.INTERNAL_HEADER: token},
        timeout=httpx2.Timeout(None, connect=2),
        # 환경의 프록시 설정을 쓰지 않는다.
        trust_env=False,
        # SDK는 follow_redirects를 보지 않고 이 값만 본다.
        max_redirects=0,
    )


async def list_tools(user_id: PydanticObjectId) -> list[ToolSpec]:
    try:
        found = await _request(user_id, lambda client: client.list_tools())
    except TimeoutError:
        raise McpClientError("TimeoutError") from None
    return [
        ToolSpec(tool.name, tool.description or "", tool.input_schema)
        for tool in found.tools
    ]


async def call_tool(
    user_id: PydanticObjectId, name: str, arguments: dict[str, Any]
) -> ToolReply:
    try:
        found = await _request(
            user_id, lambda client: client.call_tool(name, arguments)
        )
    except TimeoutError:
        return ToolReply("timeout")
    text = "".join(c.text for c in found.content if isinstance(c, types.TextContent))
    result = (found.meta or {}).get(RESULT_META)
    if result != "ok":
        return ToolReply(
            result if isinstance(result, str) else "internal_error", text=text
        )
    try:
        data = json.loads(text)
    except ValueError:
        data = None
    if not isinstance(data, dict):
        raise McpClientError("InvalidToolResult")
    return ToolReply(result, data=data)


async def _request[T](
    user_id: PydanticObjectId, send: Callable[[Client], Awaitable[T]]
) -> T:
    """요청 하나를 보낸다. 접속하지 못했을 때만 다시 시도한다. 시간을 넘으면 TimeoutError."""
    started = monotonic()
    while True:
        try:
            async with asyncio.timeout(REQUEST_SECONDS):
                return await _send_once(user_id, send)
        except TimeoutError:
            raise
        except Exception as exc:  # noqa: BLE001 - 모든 예외를 McpClientError로 바꾼다
            retry = (
                isinstance(exc, ConnectionClosedError)
                and isinstance(exc.__cause__, httpx2.TransportError)
                and monotonic() - started < RETRY_SECONDS
            )
            if not retry:
                # 원문에는 주소나 응답 내용이 있을 수 있으므로 종류만 남긴다.
                raise McpClientError(type(exc).__name__) from None
        await asyncio.sleep(RETRY_INTERVAL_SECONDS)


async def _send_once[T](
    user_id: PydanticObjectId, send: Callable[[Client], Awaitable[T]]
) -> T:
    """접속을 새로 열어 HTTP 요청 하나를 보낸다."""
    error: Exception | None = None
    with internal_auth.issue(user_id) as token:
        async with build_http_client(token) as http:
            transport = streamable_http_client(
                settings.mcp_internal_url,
                http_client=http,
                # 네트워크 오류를 ExceptionGroup이 아니라 ConnectionClosedError로 받는다.
                keep_open_on_network_error=True,
            )
            async with Client(
                transport,
                # 아래 셋이 없으면 버전 확인과 도구 목록 요청이 더 나가 1회용 값이 모자란다.
                mode=LATEST_MODERN_VERSION,
                validate_tool_results=False,
                cache=None,
            ) as client:
                # 블록 밖으로 나간 예외는 ExceptionGroup으로 감싸이므로 안에서 잡아 둔다.
                try:
                    result = await send(client)
                except Exception as exc:  # noqa: BLE001 - 블록 밖에서 다시 던진다
                    error = exc
    if error is not None:
        raise error
    return result
