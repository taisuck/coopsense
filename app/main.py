# 표준 라이브러리
import logging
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
    ServiceUnavailableError,
    UnauthorizedError,
)
from app.core.log_entry import FileOnly, RequestInfoMiddleware
from app.core.log_store import log_store
from app.core.logger import setup_logging
from app.routers.admin_api_keys.router import router as admin_api_keys_router
from app.routers.admin_logs.repository import LogRepository
from app.routers.admin_logs.router import router as admin_logs_router
from app.routers.admin_users.router import router as admin_users_router
from app.routers.api_keys.router import router as api_keys_router
from app.routers.auth.router import router as auth_router
from app.routers.chat.lifecycle import start_chat, stop_chat
from app.routers.chat.router import router as chat_router
from app.routers.mcp.router import router as mcp_router
from app.routers.mcp.server import mcp_lifespan
from app.routers.stock_prices.router import router as stock_prices_router
from app.routers.stocks.router import router as stocks_router
from app.routers.users.router import router as users_router
from app.routers.watchlist.router import router as watchlist_router

# 앱을 만들기 전에 로그를 설정해 이후의 모든 로그가 파일에도 남게 한다.
setup_logging(settings.log_level, settings.log_dir)
logger = logging.getLogger(__name__)

ERROR_STATUS: dict[type[DomainError], int] = {
    BadRequestError: status.HTTP_400_BAD_REQUEST,
    UnauthorizedError: status.HTTP_401_UNAUTHORIZED,
    ForbiddenError: status.HTTP_403_FORBIDDEN,
    NotFoundError: status.HTTP_404_NOT_FOUND,
    ConflictError: status.HTTP_409_CONFLICT,
    ServiceUnavailableError: status.HTTP_503_SERVICE_UNAVAILABLE,
}


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    client = await init_db()
    log_store.start(LogRepository().insert)
    try:
        # 채팅 워커가 MCP를 쓰므로 MCP를 먼저 시작하고 나중에 끝낸다.
        async with mcp_lifespan():
            # 채팅 워커와 MQTT 발송기. 브로커에 접속하지 못해도 앱은 뜬다.
            await start_chat()
            logger.info(
                "coopsense API 시작 (log_level=%s, log_dir=%s)",
                settings.log_level,
                FileOnly(settings.log_dir),
            )
            yield
            await stop_chat()
    finally:
        # 다른 작업이 남긴 마지막 로그까지 저장한 뒤 DB를 닫는다.
        await log_store.stop()
        await client.close()
    logger.info("coopsense API 종료")


app = FastAPI(title="coopsense API", version="0.1.0", lifespan=lifespan)

# 쿠키 인증을 쓰므로 허용할 프론트엔드 주소를 명시한다.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
# 나중에 단 것이 바깥이므로 CORS에서 난 예외에도 요청 정보가 붙는다.
app.add_middleware(RequestInfoMiddleware)

app.include_router(chat_router, prefix="/api/v1")
app.include_router(auth_router, prefix="/api/v1")
app.include_router(users_router, prefix="/api/v1")
app.include_router(admin_users_router, prefix="/api/v1")
app.include_router(stocks_router, prefix="/api/v1")
app.include_router(watchlist_router, prefix="/api/v1")
app.include_router(api_keys_router, prefix="/api/v1")
app.include_router(admin_api_keys_router, prefix="/api/v1")
app.include_router(admin_logs_router, prefix="/api/v1")
app.include_router(stock_prices_router, prefix="/api/v1")
app.include_router(mcp_router, prefix="/api/v1")


@app.exception_handler(DomainError)
async def handle_domain_error(request: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse(
        status_code=ERROR_STATUS[type(exc)], content={"detail": exc.message}
    )
