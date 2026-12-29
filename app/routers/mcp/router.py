"""MCP 엔드포인트. API 키를 확인한 뒤 MCP 서버에 넘긴다. 설계는 docs/mcp.md"""

from fastapi import APIRouter, Request
from starlette.types import Receive, Scope, Send

from app.core.exceptions import UnauthorizedError
from app.routers.api_keys.dependencies import client_ip
from app.routers.api_keys.repository import ApiKeyRepository
from app.routers.api_keys.service import ApiKeyService
from app.routers.auth.repository import UserRepository
from app.routers.mcp.server import handle_request
from app.routers.mcp.tools import McpCaller


class McpEndpoint:
    """ASGI 앱으로 등록하므로 FastAPI 의존성이 실행되지 않아 인증을 직접 부른다."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = Request(scope)
        raw = request.headers.get("X-API-Key")
        if not raw:
            raise UnauthorizedError(
                "API 키가 필요합니다. X-API-Key 헤더에 넣어 주세요."
            )
        service = ApiKeyService(ApiKeyRepository(), UserRepository())
        try:
            user, key = await service.authenticate(
                raw, "stocks:read", client_ip(request)
            )
        except UnauthorizedError as exc:
            raise UnauthorizedError(
                "유효하지 않은 API 키입니다. 새 키를 발급해 주세요."
            ) from exc
        request.state.mcp_caller = McpCaller(user, key)
        await handle_request(scope, receive, send)


router = APIRouter()
# 끝에 /를 붙인 주소도 받는다. 없으면 FastAPI가 다른 주소로 리다이렉트한다.
for path in ("/mcp", "/mcp/"):
    router.add_route(path, McpEndpoint(), methods=["POST"], include_in_schema=False)
