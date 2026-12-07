from typing import ClassVar

from beanie import Document
from pymongo import ASCENDING, IndexModel


class Stock(Document):
    """한국투자증권의 주식 종목"""

    name: str | None = None
    code: str | None = None

    class Settings:
        name = "stocks"
        indexes: ClassVar = [
            # 코드가 없는 종목끼리는 겹쳐도 되도록 문자열인 코드만 유일하게 한다.
            IndexModel(
                [("code", ASCENDING)],
                unique=True,
                partialFilterExpression={"code": {"$type": "string"}},
            )
        ]
