# 표준 라이브러리
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

# 서드파티
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# 내부 모듈
from app.core.config import settings
from app.core.database import init_db
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    DomainError,
    ForbiddenError,
    NotFoundError,
    UnauthorizedError,
)
from app.routers.admin_api_keys.router import router as admin_api_keys_router
from app.routers.admin_users.router import router as admin_users_router
from app.routers.api_keys.router import router as api_keys_router
from app.routers.auth.router import router as auth_router
from app.routers.llm.router import router as llm_router
from app.routers.stocks.router import router as stocks_router
from app.routers.users.router import router as users_router
from app.routers.watchlist.router import router as watchlist_router

ERROR_STATUS: dict[type[DomainError], int] = {
    BadRequestError: status.HTTP_400_BAD_REQUEST,
    UnauthorizedError: status.HTTP_401_UNAUTHORIZED,
    ForbiddenError: status.HTTP_403_FORBIDDEN,
    NotFoundError: status.HTTP_404_NOT_FOUND,
    ConflictError: status.HTTP_409_CONFLICT,
}


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    client = await init_db()
    yield
    await client.close()


app = FastAPI(title="coopsense API", version="0.1.0", lifespan=lifespan)

# 쿠키 인증을 쓰므로 허용할 프론트엔드 주소를 명시한다.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(llm_router, prefix="/api/v1")
app.include_router(auth_router, prefix="/api/v1")
app.include_router(users_router, prefix="/api/v1")
app.include_router(admin_users_router, prefix="/api/v1")
app.include_router(stocks_router, prefix="/api/v1")
app.include_router(watchlist_router, prefix="/api/v1")
app.include_router(api_keys_router, prefix="/api/v1")
app.include_router(admin_api_keys_router, prefix="/api/v1")


@app.exception_handler(DomainError)
async def handle_domain_error(request: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse(
        status_code=ERROR_STATUS[type(exc)], content={"detail": exc.message}
    )
