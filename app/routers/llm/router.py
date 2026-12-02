import json
from typing import Annotated
from fastapi import APIRouter, Query, status
from pydantic import BaseModel
from langchain_core.prompts import ChatPromptTemplate

from fastapi.responses import StreamingResponse

from app.core.rag_chain import rag_chain, format_docs

router = APIRouter(prefix="/llm", tags=["llm"])


# 요청 바디 모델
class ChatRequest(BaseModel):
    question: str



# 2. SSE 스트리밍 제너레이터
async def sse_generator(question: str):
    sources = []

    print(f"Received question: {question}")  # 디버깅용 로그
    # 비동기 스트리밍 실행
    async for chunk in rag_chain.astream(question):
        # 검색된 문서 정보 저장
        if "context" in chunk:
            sources = chunk["context"]
        
        # 생성된 토큰을 SSE 형식(data: ...\n\n)으로 전송
        if "answer" in chunk:
            payload = json.dumps({"type": "token", "content": chunk["answer"]}, ensure_ascii=False)
            yield f"data: {payload}\n\n"
    
    # 답변 생성이 끝나면 참고한 페이지 번호 전송
    pages = sorted({doc.metadata.get("page", 0) + 1 for doc in sources})
    source_payload = json.dumps({"type": "sources", "pages": pages}, ensure_ascii=False)
    yield f"data: {source_payload}\n\n"
    
    # 스트림 종료 신호
    yield "data: [DONE]\n\n"

@router.post("/stream")
async def chat_stream(request: ChatRequest):
    return StreamingResponse(
        sse_generator(request.question),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no", # Nginx 사용 시 버퍼링 방지
        }
    )