from pydantic import BaseModel, Field


class WatchlistStockCreate(BaseModel):
    """관심 주식 추가 요청"""

    code: str = Field(min_length=1, description="주식 코드 (stocks 컬렉션의 code)")
