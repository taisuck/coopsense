from beanie import PydanticObjectId
from pymongo.errors import DuplicateKeyError

from app.routers.watchlist.models import WatchlistStock


class WatchlistRepository:
    """watchlist_stocks 컬렉션 접근"""

    async def list_by_user(self, user_id: PydanticObjectId) -> list[WatchlistStock]:
        # 추가한 순서대로 돌려준다.
        return (
            await WatchlistStock.find({"user_id": user_id})
            .sort("created_at", "_id")
            .to_list()
        )

    async def insert(self, item: WatchlistStock) -> bool:
        """추가하고 True를 돌려준다. 이미 같은 코드가 있으면 False."""
        try:
            await item.insert()
        except DuplicateKeyError:
            return False
        return True

    async def delete(self, user_id: PydanticObjectId, code: str) -> bool:
        """지우고 True를 돌려준다. 목록에 없는 코드면 False."""
        result = await WatchlistStock.get_pymongo_collection().delete_one(
            {"user_id": user_id, "code": code}
        )
        return result.deleted_count > 0
