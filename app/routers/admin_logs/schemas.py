from datetime import date, datetime
from typing import Annotated, Self

from beanie import PydanticObjectId
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.routers.admin_logs.models import (
    LogException,
    LogLevel,
    LogLocation,
    LogRequest,
)
from app.routers.admin_users.schemas import ObjectIdStr
from app.routers.stock_prices.dependencies import check_date_format

# 상한은 date_to의 다음 날을 구할 때 넘치지 않게 한다.
LogDate = Annotated[
    date,
    Field(ge=date(2000, 1, 1), le=date(2099, 12, 31)),
    BeforeValidator(check_date_format),
]


def _check_nul(value: str) -> str:
    """MongoDB의 정규식은 NUL 글자를 받지 않는다."""
    if "\0" in value:
        raise ValueError("NUL 글자는 쓸 수 없습니다.")
    return value


SearchText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=100),
    AfterValidator(_check_nul),
]


class LogSearchParams(BaseModel):
    level: LogLevel | None = None
    date_from: LogDate | None = None
    date_to: LogDate | None = None
    q: SearchText | None = None
    before: ObjectIdStr | None = None
    limit: Annotated[int, Field(ge=1, le=100)] = 50

    @model_validator(mode="after")
    def check_period(self) -> Self:
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("date_from은 date_to보다 늦을 수 없습니다.")
        return self


class LogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: PydanticObjectId
    source: str
    level: LogLevel
    occurred_at: datetime
    logger: str
    message: str
    location: LogLocation
    exception: LogException | None
    request: LogRequest | None


class LogPage(BaseModel):
    """로그 한 페이지 (최신순)"""

    items: list[LogRead]
    has_more: bool
    next_before: str | None
