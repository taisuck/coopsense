from typing import Annotated

from pydantic import BaseModel, Field

from app.routers.api_keys.models import ApiKeyStatus
from app.routers.api_keys.schemas import ApiKeyRead


class ApiKeySearchParams(BaseModel):
    user_id: Annotated[str, Field(pattern="^[a-f0-9]{24}$")] | None = None
    status: ApiKeyStatus | None = None
    offset: Annotated[int, Field(ge=0)] = 0
    limit: Annotated[int, Field(ge=1, le=100)] = 20


class ApiKeyListResponse(BaseModel):
    items: list[ApiKeyRead]
    total: int
    offset: int
    limit: int
