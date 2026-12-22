import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import Annotated

from beanie import PydanticObjectId
from fastapi import Depends
from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.exceptions import BadRequestError, ForbiddenError, UnauthorizedError
from app.core.security import (
    create_access_token,
    create_jwt,
    create_refresh_token,
    decode_jwt,
    hash_token,
)
from app.routers.auth.google import GoogleClient, GoogleProfile
from app.routers.auth.models import Identity, RefreshToken, User, utc_now
from app.routers.auth.repository import (
    IdentityRepository,
    RefreshTokenRepository,
    UserRepository,
)

logger = logging.getLogger(__name__)

OAUTH_LIFETIME = timedelta(minutes=10)


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str


class AuthService:
    """구글 로그인과 토큰 관리"""

    def __init__(
        self,
        users: Annotated[UserRepository, Depends()],
        identities: Annotated[IdentityRepository, Depends()],
        tokens: Annotated[RefreshTokenRepository, Depends()],
        google: Annotated[GoogleClient, Depends()],
    ) -> None:
        self.users = users
        self.identities = identities
        self.tokens = tokens
        self.google = google

    def start_google_login(self, app: str | None) -> tuple[str, str]:
        """구글 로그인 주소와, 콜백에서 대조할 서명된 쿠키 값을 만든다.

        app은 로그인을 마치고 돌아갈 프론트엔드 이름이다. 서명된 쿠키에 넣어 두므로 중간에 바뀌지 않는다.
        """
        app = app or settings.default_frontend
        if app not in settings.frontend_urls:
            raise BadRequestError("알 수 없는 프론트엔드입니다.")
        values = {
            key: secrets.token_urlsafe(48) for key in ("state", "nonce", "verifier")
        }
        url = self.google.authorization_url(**values)
        return url, create_jwt({**values, "app": app}, "oauth", OAUTH_LIFETIME)

    async def finish_google_login(
        self,
        code: str | None,
        state: str | None,
        oauth_cookie: str | None,
        user_agent: str | None,
    ) -> tuple[TokenPair, str]:
        """로그인을 마치고 발급한 토큰과, 돌아갈 프론트엔드 주소를 돌려준다."""
        # logging.warning("code=%s state=%s oauth_cookie=%s", bool(code), state, oauth_cookie)
        ##
        if not code or not state or not oauth_cookie:
            raise BadRequestError("로그인 요청이 올바르지 않습니다.")
        try:
            saved = decode_jwt(oauth_cookie, "oauth")
        except UnauthorizedError as exc:
            raise BadRequestError("로그인 요청이 만료되었습니다.") from exc
        if not secrets.compare_digest(state.encode(), saved["state"].encode()):
            raise BadRequestError("로그인 요청이 올바르지 않습니다.")
        # 로그인 도중 설정에서 빠진 이름이면 기본 프론트엔드로 보낸다.
        redirect_url = settings.frontend_urls.get(
            saved.get("app", ""), settings.frontend_urls[settings.default_frontend]
        )

        profile = await self.google.fetch_profile(
            code, saved["nonce"], saved["verifier"]
        )
        user, identity = await self._find_or_create(profile)
        if user.status != "active":
            raise ForbiddenError("비활성화된 계정입니다.")
        now = utc_now()
        await self.users.touch_login(user.id, now)
        await self.identities.touch_login(identity.id, now)
        return await self._issue(user.id, user_agent), redirect_url

    async def refresh(self, token: str | None, user_agent: str | None) -> TokenPair:
        if not token:
            raise UnauthorizedError()
        token_hash = hash_token(token)
        user_id = await self.tokens.consume(token_hash)
        if user_id is None:
            saved = await self.tokens.get_by_hash(token_hash)
            if saved is not None and saved.revoked:
                # 폐기된 토큰의 재사용은 탈취로 보고 모두 폐기한다.
                await self.tokens.revoke_by_users([saved.user_id])
            raise UnauthorizedError()
        user = await self.users.get(user_id)
        if user is None or user.status != "active":
            raise UnauthorizedError()
        return await self._issue(user_id, user_agent)

    async def logout(self, token: str | None) -> None:
        if token:
            await self.tokens.revoke(hash_token(token))

    async def _issue(
        self, user_id: PydanticObjectId, user_agent: str | None
    ) -> TokenPair:
        refresh_token = create_refresh_token()
        await self.tokens.insert(
            RefreshToken(
                user_id=user_id,
                token_hash=hash_token(refresh_token),
                expires_at=utc_now() + timedelta(days=settings.refresh_token_days),
                user_agent=user_agent,
            )
        )
        return TokenPair(create_access_token(str(user_id)), refresh_token)

    async def _find_or_create(self, profile: GoogleProfile) -> tuple[User, Identity]:
        found = await self._find(profile)
        if found is not None:
            return found

        user, created = await self._match_or_create_user(profile)
        try:
            identity = await self.identities.insert(
                Identity(
                    user_id=user.id,
                    provider="google",
                    provider_user_id=profile.sub,
                    email=profile.email,
                )
            )
        except DuplicateKeyError:
            # 같은 계정의 동시 로그인이 먼저 끝났으면 그 결과를 쓴다.
            if created:
                await self.users.delete(user.id)
            found = await self._find(profile)
            if found is None:
                raise
            return found
        return user, identity

    async def _find(self, profile: GoogleProfile) -> tuple[User, Identity] | None:
        identity = await self.identities.get("google", profile.sub)
        if identity is None:
            return None
        user = await self.users.get(identity.user_id)
        if user is None:
            # 주인이 삭제된 연결은 지우고 새로 가입시킨다.
            await self.identities.delete(identity.id)
            return None
        return user, identity

    async def _match_or_create_user(self, profile: GoogleProfile) -> tuple[User, bool]:
        """같은 이메일의 회원에 연결하거나 새로 만든다. 둘째 값은 생성 여부다."""
        email = profile.email
        owner = await self.users.get_by_email(email) if email else None
        if owner is not None:
            # 양쪽 모두 검증된 이메일일 때만 연결해 계정 탈취를 막는다.
            if profile.email_verified and owner.email_verified:
                return owner, False
            email = None  # 이메일은 중복될 수 없으므로 새 회원은 이메일 없이 만든다.

        user = User(
            email=email,
            email_verified=profile.email_verified and email is not None,
            name=profile.name,
            picture=profile.picture,
        )
        try:
            return await self.users.insert(user), True
        except DuplicateKeyError as exc:
            raise BadRequestError("로그인이 겹쳤습니다. 다시 시도해 주세요.") from exc


AuthServiceDep = Annotated[AuthService, Depends()]
