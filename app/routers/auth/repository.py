import re
from datetime import datetime
from typing import Any

from beanie import PydanticObjectId

from app.routers.auth.models import (
    Identity,
    Provider,
    RefreshToken,
    Status,
    User,
    utc_now,
)


class UserRepository:
    """users 컬렉션 접근"""

    async def get(self, user_id: PydanticObjectId) -> User | None:
        return await User.get(user_id)

    async def get_many(self, user_ids: list[PydanticObjectId]) -> list[User]:
        return await User.find({"_id": {"$in": user_ids}}).to_list()

    async def get_by_email(self, email: str) -> User | None:
        return await User.find_one({"email": email})

    async def insert(self, user: User) -> User:
        return await user.insert()

    async def set_fields(
        self, user_ids: list[PydanticObjectId], fields: dict[str, Any]
    ) -> None:
        await User.get_pymongo_collection().update_many(
            {"_id": {"$in": user_ids}}, {"$set": {**fields, "updated_at": utc_now()}}
        )

    async def touch_login(self, user_id: PydanticObjectId, now: datetime) -> None:
        await User.get_pymongo_collection().update_one(
            {"_id": user_id}, {"$set": {"last_login_at": now}}
        )

    async def delete(self, user_id: PydanticObjectId) -> None:
        await User.get_pymongo_collection().delete_one({"_id": user_id})

    async def count(self, **conditions: Any) -> int:
        return await User.get_pymongo_collection().count_documents(conditions)

    async def count_created_since(self, since: datetime) -> int:
        return await self.count(created_at={"$gte": since})

    async def search(
        self,
        *,
        q: str | None,
        status: Status | None,
        role: str | None,
        provider: Provider | None,
        email_verified: bool | None,
        created_from: datetime | None,
        created_to: datetime | None,
        sort: str,
        offset: int,
        limit: int,
    ) -> tuple[list[dict[str, Any]], int]:
        """조건에 맞는 회원과 전체 건수를 돌려준다. 회원마다 identities가 붙는다."""
        match: dict[str, Any] = {}
        if q:
            pattern = {"$regex": re.escape(q), "$options": "i"}
            match["$or"] = [{"email": pattern}, {"name": pattern}]
        exact = {"status": status, "role": role, "email_verified": email_verified}
        match.update({key: value for key, value in exact.items() if value is not None})
        created: dict[str, datetime] = {}
        if created_from is not None:
            created["$gte"] = created_from
        if created_to is not None:
            created["$lt"] = created_to
        if created:
            match["created_at"] = created

        lookup: dict[str, Any] = {
            "$lookup": {
                "from": "identities",
                "localField": "_id",
                "foreignField": "user_id",
                "as": "identities",
            }
        }
        filters: list[dict[str, Any]] = [{"$match": match}]
        if provider is not None:
            filters += [lookup, {"$match": {"identities.provider": provider}}]

        direction = -1 if sort.startswith("-") else 1
        page = [
            *filters,
            # 값이 같은 회원의 순서가 페이지마다 바뀌지 않도록 _id를 함께 쓴다.
            {"$sort": {sort.lstrip("-"): direction, "_id": direction}},
            {"$skip": offset},
            {"$limit": limit},
        ]
        if provider is None:
            page.append(lookup)

        collection = User.get_pymongo_collection()
        items = await (await collection.aggregate(page)).to_list()
        counted = await (
            await collection.aggregate([*filters, {"$count": "total"}])
        ).to_list()
        return items, counted[0]["total"] if counted else 0


class IdentityRepository:
    """identities 컬렉션 접근"""

    async def get(self, provider: Provider, provider_user_id: str) -> Identity | None:
        return await Identity.find_one(
            {"provider": provider, "provider_user_id": provider_user_id}
        )

    async def list_by_user(self, user_id: PydanticObjectId) -> list[Identity]:
        return await Identity.find({"user_id": user_id}).sort("_id").to_list()

    async def insert(self, identity: Identity) -> Identity:
        return await identity.insert()

    async def touch_login(self, identity_id: PydanticObjectId, now: datetime) -> None:
        await Identity.get_pymongo_collection().update_one(
            {"_id": identity_id}, {"$set": {"last_login_at": now}}
        )

    async def delete(self, identity_id: PydanticObjectId) -> None:
        await Identity.get_pymongo_collection().delete_one({"_id": identity_id})

    async def delete_by_user(self, user_id: PydanticObjectId) -> None:
        await Identity.get_pymongo_collection().delete_many({"user_id": user_id})

    async def count_by_provider(self) -> dict[str, int]:
        cursor = await Identity.get_pymongo_collection().aggregate(
            [{"$group": {"_id": "$provider", "count": {"$sum": 1}}}]
        )
        return {row["_id"]: row["count"] for row in await cursor.to_list()}


class RefreshTokenRepository:
    """refresh_tokens 컬렉션 접근"""

    async def insert(self, token: RefreshToken) -> None:
        await token.insert()

    async def get_by_hash(self, token_hash: str) -> RefreshToken | None:
        return await RefreshToken.find_one({"token_hash": token_hash})

    async def consume(self, token_hash: str) -> PydanticObjectId | None:
        """유효한 토큰을 한 번만 폐기하고 주인의 ID를 돌려준다.

        조회와 폐기를 한 번에 처리해 동시 요청이 같은 토큰을 두 번 쓰지 못하게 한다.
        """
        row = await RefreshToken.get_pymongo_collection().find_one_and_update(
            {
                "token_hash": token_hash,
                "revoked": False,
                "expires_at": {"$gt": utc_now()},
            },
            {"$set": {"revoked": True}},
        )
        return PydanticObjectId(row["user_id"]) if row else None

    async def revoke(self, token_hash: str) -> None:
        await RefreshToken.get_pymongo_collection().update_one(
            {"token_hash": token_hash}, {"$set": {"revoked": True}}
        )

    async def revoke_by_users(self, user_ids: list[PydanticObjectId]) -> int:
        """유효한 토큰을 모두 폐기하고 그 수를 돌려준다."""
        result = await RefreshToken.get_pymongo_collection().update_many(
            {
                "user_id": {"$in": user_ids},
                "revoked": False,
                "expires_at": {"$gt": utc_now()},
            },
            {"$set": {"revoked": True}},
        )
        return result.modified_count

    async def count_active(self, user_id: PydanticObjectId) -> int:
        return await RefreshToken.get_pymongo_collection().count_documents(
            {"user_id": user_id, "revoked": False, "expires_at": {"$gt": utc_now()}}
        )

    async def delete_by_user(self, user_id: PydanticObjectId) -> None:
        await RefreshToken.get_pymongo_collection().delete_many({"user_id": user_id})
