from datetime import datetime
from typing import Annotated, Literal

from beanie import PydanticObjectId
from pydantic import BaseModel, ConfigDict, StringConstraints

from app.routers.chat.models import ChatErrorCode, ChatStatus

# 앞뒤 공백을 뺀 뒤 코드 포인트 수(len)로 1~2,000자. 공백만 있으면 0자로 보고 거절한다.
MAX_QUESTION_LENGTH = 2000
Question = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=MAX_QUESTION_LENGTH
    ),
]


class ChatMessageCreate(BaseModel):
    question: Question


class ChatMessageRead(BaseModel):
    """질문 1개와 그 답변. REST 응답과 MQTT 페이로드가 같은 형식이다. pending은 내보내지 않는다."""

    model_config = ConfigDict(from_attributes=True)

    id: PydanticObjectId
    question: str
    answer: str | None
    sources: list[int]
    status: ChatStatus
    error_code: ChatErrorCode | None
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class ChatMessagePage(BaseModel):
    """히스토리 한 페이지 (최신순)"""

    items: list[ChatMessageRead]
    has_more: bool
    next_before: str | None


class ChatMessageEvent(BaseModel):
    """MQTT 페이로드 (HTTP 응답이 아니다)"""

    type: Literal["chat.message.updated"] = "chat.message.updated"
    message: ChatMessageRead


class MqttCredentials(BaseModel):
    """브라우저 MQTT 접속 정보. password는 이 응답에서만 준다."""

    username: str
    password: str
    client_id: str
    url: str | None
    topic: str
