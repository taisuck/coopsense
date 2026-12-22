from datetime import datetime
from typing import ClassVar, Literal

from beanie import Document, PydanticObjectId
from pydantic import Field
from pymongo import ASCENDING, DESCENDING, IndexModel

from app.routers.auth.models import utc_now

ChatStatus = Literal["queued", "processing", "completed", "failed"]
ChatErrorCode = Literal[
    "llm_timeout", "llm_unavailable", "server_restarted", "internal_error"
]

# 미완료 상태. 이 상태의 문서는 pending=true다.
PENDING_STATUSES: tuple[ChatStatus, ...] = ("queued", "processing")

# 대화 기록 보관 기간. 인덱스 옵션이라 바꾸려면 collMod가 필요하므로 설정 키로 두지 않는다.
CHAT_TTL_SECONDS = 90 * 24 * 60 * 60


class ChatMessage(Document):
    """사용자별 단일 대화의 한 턴 (질문 1개와 그 답변)"""

    user_id: PydanticObjectId
    question: str
    answer: str | None = None
    sources: list[int] = Field(default_factory=list)
    status: ChatStatus = "queued"
    # 미완료(queued/processing)이면 true. 사용자당 미완료 1건을 인덱스로 보장하는 내부 필드
    pending: bool = True
    error_code: ChatErrorCode | None = None
    created_at: datetime = Field(default_factory=utc_now)
    started_at: datetime | None = None
    completed_at: datetime | None = None
    schema_version: int = 1

    class Settings:
        name = "chat_messages"
        indexes: ClassVar = [
            # 내 히스토리 최신순 조회와 before 커서
            IndexModel([("user_id", ASCENDING), ("_id", DESCENDING)]),
            # 사용자당 미완료 1건. 두 번째 미완료 insert는 DuplicateKeyError
            IndexModel(
                [("user_id", ASCENDING)],
                unique=True,
                partialFilterExpression={"pending": True},
                name="user_id_pending_unique",
            ),
            # 전체 대기열 개수, 시작 시 복구
            IndexModel([("status", ASCENDING), ("created_at", ASCENDING)]),
            # 90일 지난 기록 자동 삭제
            IndexModel(
                [("created_at", ASCENDING)],
                expireAfterSeconds=CHAT_TTL_SECONDS,
                name="created_at_ttl",
            ),
        ]


class MqttClient(Document):
    """브라우저용 MQTT 계정(Dynamic Security client) 발급 기록. 비밀번호는 저장하지 않는다."""

    user_id: PydanticObjectId
    username: str
    client_id: str
    created_at: datetime = Field(default_factory=utc_now)
    expires_at: datetime

    class Settings:
        name = "mqtt_clients"
        indexes: ClassVar = [
            IndexModel([("username", ASCENDING)], unique=True),
            IndexModel([("user_id", ASCENDING), ("created_at", ASCENDING)]),
            # 브로커 계정을 먼저 지워야 하므로 TTL이 아니라 정리 작업이 쓴다.
            IndexModel([("expires_at", ASCENDING)]),
        ]
