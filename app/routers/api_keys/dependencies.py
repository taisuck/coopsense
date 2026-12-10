from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import Request, Security
from fastapi.security import APIKeyHeader

from app.core.exceptions import UnauthorizedError
from app.routers.api_keys.models import Scope
from app.routers.api_keys.service import ApiKeyServiceDep
from app.routers.auth.models import User

api_key_header = APIKeyHeader(
    name="X-API-Key", scheme_name="apiKeyAuth", auto_error=False
)

ApiKeyHeaderDep = Annotated[str | None, Security(api_key_header)]


def api_key_user(scope: Scope) -> Callable[..., Awaitable[User]]:
    """X-API-Key로 인증하고 키 주인을 돌려주는 의존성을 만든다.

    사용 예: `user: Annotated[User, Depends(api_key_user("stocks:read"))]`
    """

    async def dependency(
        request: Request, raw: ApiKeyHeaderDep, service: ApiKeyServiceDep
    ) -> User:
        if not raw:
            raise UnauthorizedError("API 키가 필요합니다.")
        user, _ = await service.authenticate(raw, scope, client_ip(request))
        return user

    return dependency


def optional_api_key_user(scope: Scope) -> Callable[..., Awaitable[User | None]]:
    """X-API-Key가 없으면 None을, 있으면 검증한 키 주인을 돌려준다.

    키가 있는데 잘못되었으면 401, 권한이 없으면 403을 낸다.
    """

    async def dependency(
        request: Request, raw: ApiKeyHeaderDep, service: ApiKeyServiceDep
    ) -> User | None:
        if not raw:
            return None
        user, _ = await service.authenticate(raw, scope, client_ip(request))
        return user

    return dependency


def client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None
