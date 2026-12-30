from datetime import datetime
from typing import Any

from beanie import PydanticObjectId
from pymongo import ReturnDocument

from app.routers.auth.models import utc_now
from app.routers.chat.models import (
    PENDING_STATUSES,
    ChatErrorCode,
    ChatMessage,
    ChatStatus,
    MqttClient,
)


class ChatMessageRepository:
    """chat_messages 컬렉션 접근"""

    async def insert(self, message: ChatMessage) -> ChatMessage:
        """새 질문을 저장한다. 같은 사용자의 미완료 질문이 있으면 DuplicateKeyError."""
        return await message.insert()

    async def count_pending(self) -> int:
        """전체 미완료(queued/processing) 질문 수"""
        return await ChatMessage.get_pymongo_collection().count_documents(
            {"status": {"$in": list(PENDING_STATUSES)}}
        )

    async def has_pending(self, user_id: PydanticObjectId) -> bool:
        found = await ChatMessage.get_pymongo_collection().find_one(
            {"user_id": user_id, "pending": True}, {"_id": 1}
        )
        return found is not None

    async def list_page(
        self, user_id: PydanticObjectId, before: PydanticObjectId | None, limit: int
    ) -> list[ChatMessage]:
        """사용자의 메시지를 최신순(_id 내림차순)으로 limit개까지 돌려준다."""
        query: dict[str, Any] = {"user_id": user_id}
        if before is not None:
            query["_id"] = {"$lt": before}
        return await ChatMessage.find(query).sort("-_id").limit(limit).to_list()

    async def get_previous(self, message: ChatMessage) -> ChatMessage | None:
        """같은 사용자의 바로 앞 메시지. 같은 글로 다시 물은 실패는 건너뛴다."""
        return (
            await ChatMessage.find(
                {
                    "user_id": message.user_id,
                    "_id": {"$lt": message.id},
                    "$nor": [{"status": "failed", "question": message.question}],
                }
            )
            .sort("-_id")
            .first_or_none()
        )

    async def claim(self, message_id: PydanticObjectId) -> ChatMessage | None:
        """queued인 질문을 processing으로 바꾸고 돌려준다. 이미 가져간 질문이면 None."""
        return await self._update(
            {"_id": message_id, "status": "queued"},
            {"status": "processing", "started_at": utc_now()},
        )

    async def complete(
        self, message_id: PydanticObjectId, answer: str, sources: list[int]
    ) -> ChatMessage | None:
        return await self._update(
            {"_id": message_id, "status": "processing"},
            {
                "status": "completed",
                "answer": answer,
                "sources": sources,
                "pending": False,
                "completed_at": utc_now(),
            },
        )

    async def fail(
        self,
        message_id: PydanticObjectId,
        error_code: ChatErrorCode,
        statuses: tuple[ChatStatus, ...] = ("processing",),
    ) -> ChatMessage | None:
        """statuses 중 한 상태일 때만 failed로 바꾼다. 기본은 processing만."""
        return await self._update(
            {"_id": message_id, "status": {"$in": list(statuses)}},
            {
                "status": "failed",
                "error_code": error_code,
                "pending": False,
                "completed_at": utc_now(),
            },
        )

    async def list_ids(self, status: str) -> list[PydanticObjectId]:
        """상태가 status인 메시지 ID를 접수 순서대로 돌려준다."""
        cursor = ChatMessage.get_pymongo_collection().find(
            {"status": status}, {"_id": 1}
        )
        return [
            PydanticObjectId(doc["_id"])
            async for doc in cursor.sort([("created_at", 1), ("_id", 1)])
        ]

    async def delete_by_user(self, user_id: PydanticObjectId) -> None:
        await ChatMessage.get_pymongo_collection().delete_many({"user_id": user_id})

    async def _update(
        self, query: dict[str, Any], fields: dict[str, Any]
    ) -> ChatMessage | None:
        """조건에 맞을 때만 원자적으로 바꾸고 바뀐 문서를 돌려준다."""
        raw = await ChatMessage.get_pymongo_collection().find_one_and_update(
            query, {"$set": fields}, return_document=ReturnDocument.AFTER
        )
        return None if raw is None else ChatMessage.model_validate(raw)


class MqttClientRepository:
    """mqtt_clients 컬렉션 접근"""

    async def insert(self, client: MqttClient) -> MqttClient:
        return await client.insert()

    async def list_by_user(self, user_id: PydanticObjectId) -> list[MqttClient]:
        """사용자의 계정을 오래된 순으로 돌려준다."""
        return (
            await MqttClient.find({"user_id": user_id})
            .sort("created_at", "_id")
            .to_list()
        )

    async def list_by_users(self, user_ids: list[PydanticObjectId]) -> list[MqttClient]:
        return (
            await MqttClient.find({"user_id": {"$in": user_ids}})
            .sort("created_at", "_id")
            .to_list()
        )

    async def list_expired(self, now: datetime, limit: int) -> list[MqttClient]:
        return (
            await MqttClient.find({"expires_at": {"$lte": now}})
            .sort("expires_at")
            .limit(limit)
            .to_list()
        )

    async def delete(self, client_id: PydanticObjectId) -> None:
        await MqttClient.get_pymongo_collection().delete_one({"_id": client_id})
