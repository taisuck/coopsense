from datetime import datetime
from typing import Any

from beanie import PydanticObjectId

from app.routers.api_keys.models import ApiKey, ApiKeyStatus
from app.routers.auth.models import utc_now


class ApiKeyRepository:
    """api_keys 컬렉션 접근"""

    async def insert(self, key: ApiKey) -> ApiKey:
        return await key.insert()

    async def get(self, key_id: PydanticObjectId) -> ApiKey | None:
        return await ApiKey.get(key_id)

    async def get_by_hash(self, key_hash: str) -> ApiKey | None:
        return await ApiKey.find_one({"key_hash": key_hash})

    async def list_by_user(
        self, user_id: PydanticObjectId, status: ApiKeyStatus | None
    ) -> list[ApiKey]:
        query: dict[str, Any] = {"user_id": user_id}
        if status is not None:
            query["status"] = status
        return await ApiKey.find(query).sort("-created_at", "-_id").to_list()

    async def count_active(self, user_id: PydanticObjectId) -> int:
        return await ApiKey.get_pymongo_collection().count_documents(
            {"user_id": user_id, "status": "active"}
        )

    async def search(
        self,
        *,
        user_id: PydanticObjectId | None,
        status: ApiKeyStatus | None,
        offset: int,
        limit: int,
    ) -> tuple[list[ApiKey], int]:
        """조건에 맞는 키를 최근 발급 순으로 돌려주고 전체 건수도 함께 돌려준다."""
        query: dict[str, Any] = {}
        if user_id is not None:
            query["user_id"] = user_id
        if status is not None:
            query["status"] = status
        items = (
            await ApiKey.find(query)
            .sort("-created_at", "-_id")
            .skip(offset)
            .limit(limit)
            .to_list()
        )
        total = await ApiKey.get_pymongo_collection().count_documents(query)
        return items, total

    async def set_fields(
        self, key_id: PydanticObjectId, fields: dict[str, Any]
    ) -> None:
        await ApiKey.get_pymongo_collection().update_one(
            {"_id": key_id}, {"$set": fields}
        )

    async def revoke(self, key_id: PydanticObjectId) -> None:
        """활성 키만 폐기한다. 이미 폐기된 키의 폐기 시각은 바꾸지 않는다."""
        await ApiKey.get_pymongo_collection().update_one(
            {"_id": key_id, "status": "active"},
            {"$set": {"status": "revoked", "revoked_at": utc_now()}},
        )

    async def touch_used(
        self, key_id: PydanticObjectId, now: datetime, ip: str | None, before: datetime
    ) -> None:
        """마지막 사용 시각이 before보다 오래되었을 때만 갱신한다.

        요청마다 쓰지 않도록 조건을 걸어 몇 분에 한 번만 기록한다.
        """
        await ApiKey.get_pymongo_collection().update_one(
            {
                "_id": key_id,
                "$or": [{"last_used_at": None}, {"last_used_at": {"$lt": before}}],
            },
            {"$set": {"last_used_at": now, "last_used_ip": ip}},
        )

    async def delete_by_user(self, user_id: PydanticObjectId) -> None:
        await ApiKey.get_pymongo_collection().delete_many({"user_id": user_id})
