from app.routers.stocks.models import Stock

# 응답 스키마가 이름과 코드를 필수로 요구하므로 둘 다 있는 종목만 다룬다.
COMPLETE = {"name": {"$type": "string"}, "code": {"$type": "string"}}


class StockRepository:
    """stocks 컬렉션 접근"""

    async def list_all(self) -> list[Stock]:
        return await Stock.find(COMPLETE).sort("code").to_list()

    async def get_by_code(self, code: str) -> Stock | None:
        return await Stock.find_one({**COMPLETE, "code": code})
