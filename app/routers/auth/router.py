from typing import Annotated

from fastapi import APIRouter, Cookie, Header, Response, status
from fastapi.responses import RedirectResponse

from app.core.config import settings
from app.routers.auth.dependencies import RefreshCookieDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.auth.service import OAUTH_LIFETIME, AuthServiceDep, TokenPair

router = APIRouter(prefix="/auth", tags=["auth"])

OAUTH_COOKIE = "oauth_state"
OAUTH_PATH = "/api/v1/auth/google"
REFRESH_PATH = "/api/v1/auth"

UserAgentDep = Annotated[str | None, Header(include_in_schema=False)]


def set_cookie(
    response: Response, name: str, value: str, max_age: int, path: str
) -> None:
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        path=path,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )


def delete_cookie(response: Response, name: str, path: str) -> None:
    response.delete_cookie(
        name, path=path, httponly=True, secure=settings.cookie_secure, samesite="lax"
    )


def set_token_cookies(response: Response, tokens: TokenPair) -> None:
    set_cookie(
        response,
        "access_token",
        tokens.access_token,
        settings.access_token_minutes * 60,
        "/",
    )
    set_cookie(
        response,
        "refresh_token",
        tokens.refresh_token,
        settings.refresh_token_days * 86400,
        REFRESH_PATH,
    )


@router.get(
    "/google/login",
    operation_id="googleLogin",
    summary="구글 로그인 시작",
    status_code=status.HTTP_302_FOUND,
    response_class=RedirectResponse,
    responses={400: {"model": ErrorResponse}},
)
async def google_login(
    service: AuthServiceDep,
    # 로그인을 마치고 돌아갈 프론트엔드 이름 (설정의 frontend_urls). 생략하면 기본값.
    app: str | None = None,
) -> RedirectResponse:
    url, cookie = service.start_google_login(app)
    response = RedirectResponse(url, status_code=status.HTTP_302_FOUND)
    set_cookie(
        response,
        OAUTH_COOKIE,
        cookie,
        int(OAUTH_LIFETIME.total_seconds()),
        OAUTH_PATH,
    )
    return response


@router.get(
    "/google/callback",
    operation_id="googleCallback",
    summary="구글 로그인 콜백",
    status_code=status.HTTP_302_FOUND,
    response_class=RedirectResponse,
    responses={400: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
)
async def google_callback(
    service: AuthServiceDep,
    # 사용자가 동의를 취소하면 code가 없으므로 선택값으로 받아 400으로 응답한다.
    code: str | None = None,
    state: str | None = None,
    oauth_state: Annotated[str | None, Cookie(include_in_schema=False)] = None,
    user_agent: UserAgentDep = None,
) -> RedirectResponse:
    tokens, redirect_url = await service.finish_google_login(
        code, state, oauth_state, user_agent
    )
    response = RedirectResponse(redirect_url, status_code=status.HTTP_302_FOUND)
    set_token_cookies(response, tokens)
    delete_cookie(response, OAUTH_COOKIE, OAUTH_PATH)
    return response


@router.post(
    "/refresh",
    operation_id="refreshToken",
    summary="토큰 갱신",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={401: {"model": ErrorResponse}},
)
async def refresh_token(
    response: Response,
    service: AuthServiceDep,
    token: RefreshCookieDep,
    user_agent: UserAgentDep = None,
) -> None:
    set_token_cookies(response, await service.refresh(token, user_agent))


@router.post(
    "/logout",
    operation_id="logout",
    summary="로그아웃",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def logout(
    response: Response, service: AuthServiceDep, token: RefreshCookieDep
) -> None:
    await service.logout(token)
    delete_cookie(response, "access_token", "/")
    delete_cookie(response, "refresh_token", REFRESH_PATH)
