import json
import logging
from collections.abc import AsyncGenerator

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.routers.auth.dependencies import CurrentUserDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.llm.schemas import ChatRequest
from app.routers.llm.service import LlmService, LlmServiceDep

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/llm", tags=["llm"])


async def sse_generator(service: LlmService, question: str) -> AsyncGenerator[str]:
    """답변을 SSE 형식(data: ...)의 문자열로 바꾼다.

    답변 도중 오류(LLM 서버 접속 실패 등)가 나면 기록만 하고 [DONE] 없이 스트림을 닫는다.
    예외를 그대로 올리면 연결이 깔끔하게 닫히지 않아 프록시 뒤의 클라이언트가 계속 기다린다.
    """
    try:
        async for event in service.stream_answer(question):
            payload = json.dumps(event.model_dump(), ensure_ascii=False)
            yield f"data: {payload}\n\n"
    except Exception:
        logger.exception("답변 스트리밍 중 오류")
        return

    # 스트림 종료 신호
    yield "data: [DONE]\n\n"


@router.post(
    "/stream",
    operation_id="chatStream",
    summary="질문에 대한 답변 스트리밍",
    responses={401: {"model": ErrorResponse}},
)
async def chat_stream(
    request: ChatRequest, service: LlmServiceDep, _user: CurrentUserDep
) -> StreamingResponse:
    """로그인한 활성 사용자만 질문할 수 있다."""
    return StreamingResponse(
        sse_generator(service, request.question),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # Nginx 사용 시 버퍼링 방지
        },
    )
