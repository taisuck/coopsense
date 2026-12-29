"""채팅 백그라운드 작업의 시작과 종료. main.py의 lifespan이 부른다."""

import asyncio
import contextlib
import logging

from app.core.config import settings
from app.routers.chat.broker import dynsec, publisher
from app.routers.chat.repository import MqttClientRepository
from app.routers.chat.service import MqttCredentialService
from app.routers.chat.worker import chat_worker
from app.routers.mcp import internal_auth

logger = logging.getLogger(__name__)

# 만료된 브라우저용 MQTT 계정을 정리하는 간격(초)
CLEANUP_INTERVAL_SECONDS = 600

_cleanup_task: asyncio.Task[None] | None = None


async def start_chat() -> None:
    """MQTT 발송기, 질문 처리 워커(시작 시 복구 포함), 계정 정리 작업을 시작한다.

    브로커에 접속하지 못해도 예외를 내지 않는다 (질문 처리와 히스토리는 동작한다).
    """
    global _cleanup_task
    if settings.chat_stock_enabled and not internal_auth.available():
        # 값은 로그에 적지 않는다.
        logger.warning(
            "MCP_INTERNAL_URL이 올바르지 않아 채팅의 시세 답변을 끔 "
            "(http://127.0.0.1:포트/api/v1/mcp 형식만 쓸 수 있음)"
        )
    await publisher.start()
    await chat_worker.start()
    _cleanup_task = asyncio.create_task(_cleanup_loop(), name="mqtt-cleanup")


async def stop_chat() -> None:
    global _cleanup_task
    if _cleanup_task is not None:
        _cleanup_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await _cleanup_task
        _cleanup_task = None
    await chat_worker.stop()
    await publisher.stop()


async def _cleanup_loop() -> None:
    service = MqttCredentialService(MqttClientRepository(), dynsec)
    while True:
        try:
            removed = await service.cleanup_expired()
            if removed:
                logger.info("만료된 MQTT 계정 %d개를 지움", removed)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("만료된 MQTT 계정 정리 실패")
        await asyncio.sleep(CLEANUP_INTERVAL_SECONDS)
