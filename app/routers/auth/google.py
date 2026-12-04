import base64
import hashlib
import time
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
import jwt

from app.core.config import settings
from app.core.exceptions import BadRequestError

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
ISSUERS = {"https://accounts.google.com", "accounts.google.com"}


@dataclass(frozen=True)
class GoogleProfile:
    """구글이 알려준 사용자 정보"""

    sub: str
    email: str | None
    email_verified: bool
    name: str | None
    picture: str | None


class GoogleClient:
    """구글 로그인 서버와 통신한다."""

    def authorization_url(self, state: str, nonce: str, verifier: str) -> str:
        digest = hashlib.sha256(verifier.encode()).digest()
        params = {
            "client_id": settings.google_client_id,
            "redirect_uri": settings.google_redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
            "code_challenge_method": "S256",
        }
        return f"{AUTH_URL}?{urlencode(params)}"

    async def fetch_profile(
        self, code: str, nonce: str, verifier: str
    ) -> GoogleProfile:
        """인증 코드를 ID 토큰으로 바꾸고 내용을 검증한다."""
        data = {
            "code": code,
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "redirect_uri": settings.google_redirect_uri,
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        }
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.post(TOKEN_URL, data=data)
            response.raise_for_status()
            return self.parse_id_token(response.json()["id_token"], nonce)
        except (httpx.HTTPError, jwt.InvalidTokenError, KeyError, ValueError) as exc:
            raise BadRequestError("구글 로그인에 실패했습니다.") from exc

    @staticmethod
    def parse_id_token(id_token: str, nonce: str) -> GoogleProfile:
        """ID 토큰의 발급자, 대상, 만료, nonce를 확인한다.

        구글 서버에서 TLS로 직접 받은 토큰이므로 OpenID Connect 규격에 따라
        서명 검증은 생략한다. 브라우저가 보낸 토큰에는 쓰면 안 된다.
        """
        claims = jwt.decode(id_token, options={"verify_signature": False})
        if (
            claims["iss"] not in ISSUERS
            or claims["aud"] != settings.google_client_id
            or claims["exp"] <= time.time()
            or claims["nonce"] != nonce
        ):
            raise ValueError("ID 토큰이 올바르지 않습니다.")
        email = claims.get("email")
        return GoogleProfile(
            sub=claims["sub"],
            email=email.lower() if email else None,
            email_verified=claims.get("email_verified") in (True, "true"),
            name=claims.get("name"),
            picture=claims.get("picture"),
        )
