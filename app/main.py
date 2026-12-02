# 표준 라이브러리
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

# 서드파티
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

# 내부 모듈
# from app.core.database import engine
# from app.users.exceptions import DuplicateEmailError
# from app.users.router import router as users_router

from app.routers.llm.router import router as llm_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    # await engine.dispose()

app = FastAPI(lifespan=lifespan)

# 프론트엔드(React, Vue 등) 연동을 위한 CORS 설정
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # 실제 운영 시에는 프론트엔드 도메인으로 제한하세요
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router( llm_router, prefix="/api/v1")

# app.include_router(users_router, prefix="/api/v1")

# @app.exception_handler(DuplicateEmailError)
# async def handle_duplicate(request: Request, exc: DuplicateEmailError):
#     return JSONResponse(status_code=409, content={"detail": "이미 사용 중인 이메일입니다."})