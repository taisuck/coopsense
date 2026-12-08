from typing import Annotated

from beanie import PydanticObjectId
from bson.errors import InvalidId
from fastapi import Depends, Request, Security
from fastapi.security import APIKeyCookie

from app.core.config import settings
from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.core.security import decode_jwt
from app.routers.auth.models import User
from app.routers.auth.repository import UserRepository

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

access_cookie = APIKeyCookie(
    name="access_token", scheme_name="accessCookie", auto_error=False
)
refresh_cookie = APIKeyCookie(
    name="refresh_token", scheme_name="refreshCookie", auto_error=False
)

RefreshCookieDep = Annotated[str | None, Security(refresh_cookie)]


async def get_current_user(
    token: Annotated[str | None, Security(access_cookie)],
    users: Annotated[UserRepository, Depends()],
) -> User:
    """로그인한 활성 사용자를 돌려준다. 비활성화된 계정은 즉시 막는다."""
    if not token:
        raise UnauthorizedError()
    try:
        user_id = PydanticObjectId(decode_jwt(token, "access").get("sub"))
    except (InvalidId, TypeError) as exc:
        raise UnauthorizedError() from exc
    user = await users.get(user_id)
    if user is None or user.status != "active":
        raise UnauthorizedError()
    return user


CurrentUserDep = Annotated[User, Depends(get_current_user)]


async def get_optional_user(
    token: Annotated[str | None, Security(access_cookie)],
    users: Annotated[UserRepository, Depends()],
) -> User | None:
    """로그인하지 않았으면 None을 돌려준다.

    토큰이 있는데 잘못되었거나 만료되었으면 get_current_user처럼 401을 낸다.
    클라이언트가 401을 받아야 토큰을 다시 발급받기 때문이다.
    """
    if not token:
        return None
    return await get_current_user(token, users)


OptionalUserDep = Annotated[User | None, Depends(get_optional_user)]


async def get_admin_user(request: Request, user: CurrentUserDep) -> User:
    """관리자인지, 변경 요청이라면 허용된 화면에서 왔는지(CSRF) 확인한다."""
    if user.role != "admin":
        raise ForbiddenError("관리자 권한이 필요합니다.")
    if (
        request.method not in SAFE_METHODS
        and request.headers.get("origin") not in settings.allowed_origins
    ):
        raise ForbiddenError("허용되지 않은 출처의 요청입니다.")
    return user


AdminUserDep = Annotated[User, Depends(get_admin_user)]
