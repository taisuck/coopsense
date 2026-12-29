from app.routers.stocks.models import Stock

# 응답 스키마가 이름과 코드를 필수로 요구하므로 둘 다 있는 종목만 다룬다.
COMPLETE = {"name": {"$type": "string"}, "code": {"$type": "string"}}


class StockRepository:
    """stocks 컬렉션 접근"""

    async def list_all(self) -> list[Stock]:
        return await Stock.find(COMPLETE).sort("code").to_list()

    async def get_by_code(self, code: str) -> Stock | None:
        return await Stock.find_one({**COMPLETE, "code": code})

    async def list_names(self) -> list[tuple[str, str]]:
        """전체 종목의 (이름, 코드). 채팅이 질문에서 종목을 찾을 때 쓴다."""
        cursor = Stock.get_pymongo_collection().find(
            COMPLETE, {"_id": 0, "name": 1, "code": 1}
        )
        return [(row["name"], row["code"]) for row in await cursor.to_list()]
