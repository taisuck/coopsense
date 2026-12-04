from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import Depends
from langchain_core.documents import Document

from app.core.rag_chain import rag_chain
from app.routers.llm.schemas import LlmSourcesEvent, LlmTokenEvent


class LlmService:
    """사내 문서 기반 질의응답"""

    async def stream_answer(
        self, question: str
    ) -> AsyncGenerator[LlmTokenEvent | LlmSourcesEvent]:
        """답변 조각을 차례로 내보내고, 끝나면 참고한 페이지 번호를 내보낸다."""
        sources: list[Document] = []

        async for chunk in rag_chain.astream(question):
            # 검색된 문서 정보 저장
            if "context" in chunk:
                sources = chunk["context"]

            if "answer" in chunk:
                yield LlmTokenEvent(content=chunk["answer"])

        pages = sorted({doc.metadata.get("page", 0) + 1 for doc in sources})
        yield LlmSourcesEvent(pages=pages)


LlmServiceDep = Annotated[LlmService, Depends()]
