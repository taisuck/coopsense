from typing import Literal

from pydantic import BaseModel


class ChatRequest(BaseModel):
    question: str


class LlmTokenEvent(BaseModel):
    """답변 조각"""

    type: Literal["token"] = "token"
    content: str


class LlmSourcesEvent(BaseModel):
    """참고한 문서의 페이지 번호"""

    type: Literal["sources"] = "sources"
    pages: list[int]
