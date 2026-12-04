from fastapi import APIRouter

from app.routers.auth.dependencies import CurrentUserDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.users.schemas import UserRead

router = APIRouter(prefix="/users", tags=["users"])


@router.get(
    "/me",
    operation_id="getMe",
    summary="내 정보 조회",
    response_model=UserRead,
    responses={401: {"model": ErrorResponse}},
)
async def get_me(user: CurrentUserDep) -> UserRead:
    return UserRead.model_validate(user)
