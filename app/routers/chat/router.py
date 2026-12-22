from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.routers.auth.dependencies import CurrentUserDep
from app.routers.auth.schemas import ErrorResponse
from app.routers.chat.schemas import (
    ChatMessageCreate,
    ChatMessagePage,
    ChatMessageRead,
    MqttCredentials,
)
from app.routers.chat.service import ChatServiceDep, MqttCredentialServiceDep

# 로그인한 활성 사용자만 쓸 수 있다.
router = APIRouter(
    prefix="/chat",
    tags=["chat"],
    responses={401: {"model": ErrorResponse}},
)


@router.post(
    "/messages",
    operation_id="createChatMessage",
    summary="질문 접수",
    description="질문을 저장하고 바로 돌려준다. 답변은 백그라운드에서 만들고 MQTT로 알린다.",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=ChatMessageRead,
    responses={
        409: {
            "model": ErrorResponse,
            "description": "답변을 기다리는 질문이 이미 있음",
        },
        503: {"model": ErrorResponse, "description": "전체 대기열이 가득 참"},
    },
)
async def create_chat_message(
    user: CurrentUserDep, data: ChatMessageCreate, service: ChatServiceDep
) -> ChatMessageRead:
    return await service.create(user, data)


@router.get(
    "/messages",
    operation_id="listChatMessages",
    summary="내 대화 히스토리",
    description="최신순. 다음 페이지는 before에 next_before를 넣어 받는다.",
    response_model=ChatMessagePage,
)
async def list_chat_messages(
    user: CurrentUserDep,
    service: ChatServiceDep,
    before: Annotated[str | None, Query(pattern="^[a-f0-9]{24}$")] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> ChatMessagePage:
    return await service.history(user, before, limit)


@router.post(
    "/mqtt-credentials",
    operation_id="issueMqttCredentials",
    summary="MQTT 접속 정보 발급",
    description="호출마다 새 MQTT 계정을 만든다. 비밀번호는 이 응답에서만 준다.",
    response_model=MqttCredentials,
    responses={
        503: {"model": ErrorResponse, "description": "브로커에 연결할 수 없음"},
    },
)
async def issue_mqtt_credentials(
    user: CurrentUserDep, service: MqttCredentialServiceDep, response: Response
) -> MqttCredentials:
    credentials = await service.issue(user)
    response.headers["Cache-Control"] = "no-store"
    return credentials
