import logging
import secrets
from datetime import datetime, timedelta
from typing import Annotated, Any

from beanie import PydanticObjectId
from fastapi import Depends
from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.exceptions import ConflictError, ServiceUnavailableError
from app.core.log_entry import FileOnly
from app.routers.auth.models import User, utc_now
from app.routers.chat.broker import BrokerError, DynSecAdmin, DynSecDep, user_topic
from app.routers.chat.models import ChatMessage, MqttClient
from app.routers.chat.repository import ChatMessageRepository, MqttClientRepository
from app.routers.chat.schemas import (
    ChatMessageCreate,
    ChatMessagePage,
    ChatMessageRead,
    MqttCredentials,
)
from app.routers.chat.worker import ChatWorkerDep

logger = logging.getLogger(__name__)

PENDING_MESSAGE = "아직 답변을 기다리는 질문이 있습니다."
QUEUE_FULL_MESSAGE = "지금은 질문이 많아 받을 수 없습니다. 잠시 후 다시 시도해 주세요."
BROKER_MESSAGE = "실시간 알림 서버에 연결할 수 없습니다."
# 만료 계정 정리 때 관리 명령 한 번에 지울 계정 수
CLEANUP_BATCH_SIZE = 50


def mongo_now() -> datetime:
    """MongoDB가 밀리초까지만 저장하므로, 응답과 저장 값이 같도록 미리 자른다."""
    now = utc_now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class ChatService:
    """질문 접수와 히스토리"""

    def __init__(
        self,
        messages: Annotated[ChatMessageRepository, Depends()],
        worker: ChatWorkerDep,
    ) -> None:
        self.messages = messages
        self.worker = worker

    async def create(self, user: User, data: ChatMessageCreate) -> ChatMessageRead:
        """질문을 저장하고 처리 대기열에 넣는다. 사용자당 미완료 1건(409), 전체 상한(503)."""
        assert user.id is not None
        # 개수 확인과 저장 사이에 다른 접수가 끼어들어 상한을 넘지 않게 한다 (단일 프로세스 가정).
        async with self.worker.admission_lock:
            pending = await self.messages.count_pending()
            if pending >= settings.chat_queue_limit:
                # 409를 503보다 먼저 판단한다.
                if await self.messages.has_pending(user.id):
                    logger.info("질문 거절(409, 미완료 있음) user=%s", user.id)
                    raise ConflictError(PENDING_MESSAGE)
                logger.warning(
                    "질문 거절(503, 대기열 가득 참) user=%s 미완료=%d 상한=%d",
                    user.id,
                    pending,
                    settings.chat_queue_limit,
                )
                raise ServiceUnavailableError(QUEUE_FULL_MESSAGE)
            try:
                message = await self.messages.insert(
                    ChatMessage(
                        user_id=user.id, question=data.question, created_at=mongo_now()
                    )
                )
            except DuplicateKeyError as exc:
                logger.info("질문 거절(409, 미완료 있음) user=%s", user.id)
                raise ConflictError(PENDING_MESSAGE) from exc
        assert message.id is not None
        # 질문 원문은 남기지 않는다.
        logger.info(
            "질문 접수 id=%s user=%s 길이=%d 미완료=%d",
            message.id,
            user.id,
            len(message.question),
            pending + 1,
        )
        self.worker.notify(message)
        self.worker.enqueue(message.id)
        return ChatMessageRead.model_validate(message)

    async def history(
        self, user: User, before: str | None, limit: int
    ) -> ChatMessagePage:
        """최신순 한 페이지. limit+1건을 읽어 더 있는지 판단한다."""
        assert user.id is not None
        rows = await self.messages.list_page(
            user.id, PydanticObjectId(before) if before else None, limit + 1
        )
        has_more = len(rows) > limit
        rows = rows[:limit]
        return ChatMessagePage(
            items=[ChatMessageRead.model_validate(row) for row in rows],
            has_more=has_more,
            next_before=str(rows[-1].id) if has_more else None,
        )


def role_name(user_id: str) -> str:
    return f"coopsense-user-{user_id}"


def _error(response: dict[str, Any]) -> str | None:
    error = response.get("error")
    return str(error) if error else None


def _is_missing(error: str) -> bool:
    """지우려는 계정·역할이 이미 없다는 응답인지"""
    return "not found" in error.lower()


class MqttCredentialService:
    """브라우저용 MQTT 계정 발급과 정리 (Mosquitto Dynamic Security)"""

    def __init__(
        self,
        clients: Annotated[MqttClientRepository, Depends()],
        admin: DynSecDep,
    ) -> None:
        self.clients = clients
        self.admin: DynSecAdmin = admin

    async def issue(self, user: User) -> MqttCredentials:
        """호출마다 새 계정을 만들어 돌려준다. 브로커 오류는 503."""
        assert user.id is not None
        user_id = str(user.id)
        role = role_name(user_id)
        topic = user_topic(user_id)
        username = f"coopsense-user-{user_id}-{secrets.token_hex(8)}"
        password = secrets.token_urlsafe(32)

        role_response, client_response = await self._execute(
            [
                {
                    "command": "createRole",
                    "rolename": role,
                    "acls": [
                        {
                            "acltype": "subscribeLiteral",
                            "topic": topic,
                            "priority": 0,
                            "allow": True,
                        }
                    ],
                },
                {
                    "command": "createClient",
                    "username": username,
                    "password": password,
                    "clientid": username,
                    "roles": [{"rolename": role}],
                },
            ]
        )
        role_error = _error(role_response)
        if role_error and "already exists" not in role_error.lower():
            logger.warning(
                "MQTT 역할 생성 실패 role=%s: %s", role, FileOnly(role_error)
            )
        client_error = _error(client_response)
        if client_error:
            logger.warning(
                "MQTT 계정 생성 실패 username=%s: %s",
                FileOnly(username),
                FileOnly(client_error),
            )
            raise ServiceUnavailableError(BROKER_MESSAGE)

        now = mongo_now()
        try:
            await self.clients.insert(
                MqttClient(
                    user_id=user.id,
                    username=username,
                    client_id=username,
                    created_at=now,
                    expires_at=now + timedelta(hours=settings.mqtt_client_ttl_hours),
                )
            )
        except Exception:
            # 기록이 없으면 정리할 수 없으므로 브로커 계정도 지운다.
            await self._delete_on_broker([username])
            raise

        await self._trim(user.id)
        return MqttCredentials(
            username=username,
            password=password,
            client_id=username,
            url=settings.mqtt_public_url,
            topic=topic,
        )

    async def cleanup_expired(self) -> int:
        """만료 계정을 브로커에서 지우고 기록도 지운다. 지운 수를 돌려준다."""
        removed = 0
        while True:
            expired = await self.clients.list_expired(utc_now(), CLEANUP_BATCH_SIZE)
            if not expired:
                return removed
            count = await self._remove(expired)
            removed += count
            # 하나도 못 지웠으면(브로커 장애 등) 다음 주기에 다시 한다.
            if count == 0 or len(expired) < CLEANUP_BATCH_SIZE:
                return removed

    async def remove_users(
        self, user_ids: list[PydanticObjectId], *, delete_roles: bool = False
    ) -> None:
        """여러 사용자의 계정(회원 삭제면 역할까지)을 관리 명령 한 번으로 지운다.

        회원 비활성화·삭제에서 쓴다. 브로커 오류는 로그만 남기고, 못 지운 계정 기록은
        남겨 두어 만료 정리 작업이 나중에 다시 지운다. (역할은 다시 지우지 않는다.)
        """
        if not user_ids:
            return
        clients = await self.clients.list_by_users(user_ids)
        roles = (
            [role_name(str(user_id)) for user_id in user_ids] if delete_roles else []
        )
        if not clients and not roles:
            return
        deleted = await self._delete_on_broker([c.username for c in clients], roles)
        await self._forget(clients, deleted)

    async def _trim(self, user_id: PydanticObjectId) -> None:
        """사용자 계정이 상한을 넘으면 오래된 것부터 지운다. 실패는 로그만 남긴다."""
        clients = await self.clients.list_by_user(user_id)
        excess = len(clients) - settings.mqtt_clients_per_user
        if excess > 0:
            await self._remove(clients[:excess])

    async def _remove(self, clients: list[MqttClient]) -> int:
        """브로커에서 지우는 데 성공했거나 이미 없는 계정만 기록을 지운다."""
        if not clients:
            return 0
        deleted = await self._delete_on_broker([c.username for c in clients])
        return await self._forget(clients, deleted)

    async def _forget(self, clients: list[MqttClient], deleted: set[str]) -> int:
        """브로커에서 지워진 계정의 기록을 지우고 그 수를 돌려준다."""
        count = 0
        for client in clients:
            if client.username in deleted:
                assert client.id is not None
                await self.clients.delete(client.id)
                count += 1
        return count

    async def _delete_on_broker(
        self, usernames: list[str], roles: list[str] | None = None
    ) -> set[str]:
        """브로커에서 계정(과 역할)을 한 번의 관리 명령으로 지운다.

        지워졌거나 원래 없던 계정 이름을 돌려준다. 역할 삭제 실패는 로그만 남긴다.
        """
        roles = roles or []
        commands = [{"command": "deleteClient", "username": name} for name in usernames]
        commands += [{"command": "deleteRole", "rolename": role} for role in roles]
        try:
            responses = await self.admin.execute(commands)
        except BrokerError as exc:
            logger.warning(
                "MQTT 계정·역할 삭제 실패 (계정 %d건, 역할 %d건): %s",
                len(usernames),
                len(roles),
                exc,
            )
            return set()
        deleted: set[str] = set()
        for name, response in zip(usernames, responses[: len(usernames)], strict=True):
            error = _error(response)
            if error and not _is_missing(error):
                logger.warning(
                    "MQTT 계정 삭제 실패 username=%s: %s",
                    FileOnly(name),
                    FileOnly(error),
                )
            else:
                deleted.add(name)
        for role, response in zip(roles, responses[len(usernames) :], strict=True):
            error = _error(response)
            if error and not _is_missing(error):
                logger.warning("MQTT 역할 삭제 실패 role=%s: %s", role, FileOnly(error))
        return deleted

    async def _execute(self, commands: list[dict[str, Any]]) -> list[dict[str, Any]]:
        try:
            return await self.admin.execute(commands)
        except BrokerError as exc:
            logger.warning("MQTT 관리 명령 실패: %s", exc)
            raise ServiceUnavailableError(BROKER_MESSAGE) from exc


ChatServiceDep = Annotated[ChatService, Depends()]
MqttCredentialServiceDep = Annotated[MqttCredentialService, Depends()]
