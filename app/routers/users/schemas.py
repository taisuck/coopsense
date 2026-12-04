from beanie import PydanticObjectId
from pydantic import BaseModel, ConfigDict

from app.routers.auth.models import Role, Status


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: PydanticObjectId
    email: str | None = None
    name: str | None = None
    picture: str | None = None
    role: Role
    status: Status
