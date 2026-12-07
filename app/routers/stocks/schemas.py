from beanie import PydanticObjectId
from pydantic import BaseModel, ConfigDict


class StockRead(BaseModel):
    """주식 종목 응답 (docs/openapi.yml의 Stock)"""

    model_config = ConfigDict(from_attributes=True)

    id: PydanticObjectId
    name: str
    code: str
