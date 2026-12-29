"""MCP 엔드포인트. API 키나 채팅의 내부 인증을 확인한 뒤 MCP 서버에 넘긴다. 설계는 docs/mcp.md"""

from fastapi import APIRouter, Request
from starlette.types import Receive, Scope, Send

from app.core.exceptions import UnauthorizedError
from app.routers.api_keys.dependencies import client_ip
from app.routers.api_keys.repository import ApiKeyRepository
from app.routers.api_keys.service import ApiKeyService
from app.routers.auth.models import User
from app.routers.auth.repository import UserRepository
from app.routers.mcp import internal_auth
from app.routers.mcp.server import handle_request
from app.routers.mcp.tools import McpCaller


class McpEndpoint:
    """ASGI 앱으로 등록하므로 FastAPI 의존성이 실행되지 않아 인증을 직접 부른다."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = Request(scope)
        request.state.mcp_caller = await self._authenticate(request)
        await handle_request(scope, receive, send)

    async def _authenticate(self, request: Request) -> McpCaller:
        raw = request.headers.get("X-API-Key")
        # 키가 있으면 비었거나 틀렸어도 내부 인증으로 넘어가지 않는다.
        if raw is None and (user := await self._internal_user(request)):
            return McpCaller(user, key=None)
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
        return McpCaller(user, key)

    async def _internal_user(self, request: Request) -> User | None:
        """채팅 워커가 보낸 요청이면 질문한 사용자. 거절한 이유는 알리지 않는다."""
        token = request.headers.get(internal_auth.INTERNAL_HEADER)
        # 자기 자신이 보낸 요청이 아니면 값을 찾아보지도 지우지도 않는다.
        if (
            not token
            or not internal_auth.available()
            or not internal_auth.is_from_self(request)
        ):
            return None
        user_id = internal_auth.consume(token)
        user = await UserRepository().get(user_id) if user_id else None
        return user if user is not None and user.status == "active" else None


router = APIRouter()
# 끝에 /를 붙인 주소도 받는다. 없으면 FastAPI가 다른 주소로 리다이렉트한다.
for path in ("/mcp", "/mcp/"):
    router.add_route(path, McpEndpoint(), methods=["POST"], include_in_schema=False)
