"""채팅 질문을 백그라운드에서 처리하는 워커.

접수된 질문 ID를 프로세스 안의 asyncio 큐에 넣고, CHAT_WORKER_CONCURRENCY개의 작업이 꺼내 처리한다.
상태가 바뀔 때마다 DB에 먼저 저장한 뒤 사용자 토픽으로 MQTT 알림을 보낸다.

[가정] API는 단일 프로세스다. 시작 시 processing을 실패로 바꾸는 복구가 다른 프로세스의 작업을 끊지 않는다.
"""

import asyncio
import logging
import traceback
from typing import Annotated

import httpx
from beanie import PydanticObjectId
from fastapi import Depends

from app.core.config import settings
from app.core.log_entry import FileOnly
from app.core.rag_chain import rag_chain
from app.core.timed_llm import llm_message_id
from app.routers.chat import followup, stock_answer
from app.routers.chat.broker import MqttPublisher, publisher, user_topic
from app.routers.chat.models import PENDING_STATUSES, ChatErrorCode, ChatMessage
from app.routers.chat.repository import ChatMessageRepository
from app.routers.chat.schemas import ChatMessageEvent, ChatMessageRead

logger = logging.getLogger(__name__)

# 이 패키지에서 난 예외는 LLM 쪽(Ollama, Chroma) 연결 실패나 오류 응답으로 본다.
UNAVAILABLE_MODULES = {"ollama", "chromadb", "httpx", "httpcore"}


async def generate_answer(question: str) -> tuple[str, list[int]]:
    """RAG로 답변을 만들고, 참고한 페이지 번호(1부터, 중복 없이 오름차순)를 함께 돌려준다."""
    result = await rag_chain.ainvoke(question)
    pages = sorted({doc.metadata.get("page", 0) + 1 for doc in result["context"]})
    return result["answer"], pages


def classify_error(exc: BaseException) -> ChatErrorCode:
    """처리 중 예외를 실패 사유 코드로 바꾼다."""
    if isinstance(exc, (TimeoutError, httpx.TimeoutException)):
        return "llm_timeout"
    if (
        isinstance(exc, (OSError, httpx.HTTPError))
        or type(exc).__module__.split(".")[0] in UNAVAILABLE_MODULES
    ):
        return "llm_unavailable"
    return "internal_error"


class ChatWorker:
    """질문 대기열, 처리 작업, 결과 알림"""

    def __init__(self, messages: ChatMessageRepository, mqtt: MqttPublisher) -> None:
        self.messages = messages
        self.mqtt = mqtt
        self._queue: asyncio.Queue[PydanticObjectId] | None = None
        self._tasks: list[asyncio.Task[None]] = []
        # 접수(대기열 상한 확인 + 저장)를 한 번에 하나씩 하기 위한 lock.
        # 이벤트 루프에 묶이므로 start()에서 만든다.
        self.admission_lock = asyncio.Lock()

    async def start(self) -> None:
        """중단된 작업을 복구하고 처리 작업을 시작한다."""
        self._queue = asyncio.Queue()
        self.admission_lock = asyncio.Lock()
        await self.recover()
        self._tasks = [
            asyncio.create_task(self._run(), name=f"chat-worker-{i}")
            for i in range(settings.chat_worker_concurrency)
        ]

    async def stop(self) -> None:
        """처리 작업을 멈춘다. 처리 중이던 질문은 다음 시작 때 server_restarted로 바뀐다."""
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []
        self._queue = None

    async def recover(self) -> None:
        """앱 시작 시 processing은 실패로 바꾸고, queued는 접수 순서대로 다시 큐에 넣는다."""
        assert self._queue is not None
        for message_id in await self.messages.list_ids("processing"):
            failed = await self.messages.fail(message_id, "server_restarted")
            if failed is not None:
                self.notify(failed)
        queued = await self.messages.list_ids("queued")
        for message_id in queued:
            self._queue.put_nowait(message_id)
        if queued:
            logger.info("대기 중이던 질문 %d건을 다시 큐에 넣음", len(queued))

    def enqueue(self, message_id: PydanticObjectId) -> None:
        if self._queue is None:
            raise RuntimeError("채팅 워커가 시작되지 않았습니다.")
        self._queue.put_nowait(message_id)

    def notify(self, message: ChatMessage) -> None:
        """메시지의 현재 상태를 그 사용자 토픽으로 알린다. 실패는 로그로만 남는다."""
        event = ChatMessageEvent(message=ChatMessageRead.model_validate(message))
        self.mqtt.publish(
            user_topic(str(message.user_id)), event.model_dump_json().encode()
        )

    async def process(self, message_id: PydanticObjectId) -> None:
        """질문 하나를 처리한다. 다른 작업이 이미 가져간 질문이면 아무것도 하지 않는다."""
        message = await self.messages.claim(message_id)
        if message is None:
            logger.debug("이미 다른 작업이 가져간 질문 id=%s", message_id)
            return
        logger.debug("채팅 처리 시작 id=%s", message_id)
        llm_message_id.set(message_id)
        self.notify(message)

        asked = followup.Asked(message.question)
        question = None
        try:
            started = asyncio.get_running_loop().time()
            async with asyncio.timeout(settings.llm_timeout_seconds):
                asked = await followup.resolve(message, self.messages)
                # 문서 질문이면 None
                question = await stock_answer.classify(message, asked.text, started)
                if question is None:
                    answer, pages = await generate_answer(asked.text)
                else:
                    answer, pages = await stock_answer.answer(message, question), []
                answer = followup.decorate(asked, answer, is_document=question is None)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            code = classify_error(exc)
            if question is None and not asked.rewritten:
                # 오류 원문은 로그에만 남긴다.
                logger.warning(
                    "채팅 처리 실패 id=%s code=%s: %r",
                    message_id,
                    code,
                    exc,
                    exc_info=True,
                )
            else:
                # 오류 원문에 도구 인자나 바꾼 질문이 있을 수 있어 종류와 위치만 남긴다.
                logger.warning(
                    "채팅 처리 실패 id=%s code=%s: %s\n%s",
                    message_id,
                    code,
                    type(exc).__name__,
                    FileOnly("".join(traceback.format_tb(exc.__traceback__)), exc),
                )
            await self._finish(await self.messages.fail(message_id, code))
            return

        done = await self.messages.complete(message_id, answer, pages)
        if done is not None and done.started_at and done.completed_at:
            logger.info(
                "채팅 처리 완료 id=%s 처리=%.1f초 대기=%.1f초 참고=%d페이지",
                message_id,
                (done.completed_at - done.started_at).total_seconds(),
                (done.started_at - done.created_at).total_seconds(),
                len(pages),
            )
        await self._finish(done)

    async def _finish(self, message: ChatMessage | None) -> None:
        if message is not None:
            self.notify(message)

    async def _run(self) -> None:
        assert self._queue is not None
        queue = self._queue
        while True:
            message_id = await queue.get()
            try:
                await self.process(message_id)
            except asyncio.CancelledError:
                raise
            except Exception:
                # DB 오류 등. 미완료로 남지 않도록 실패 처리를 한 번 더 시도한다.
                # 가져가기(claim) 전에 실패했으면 아직 queued이므로 두 상태 모두 대상으로 한다.
                logger.exception("채팅 처리 중 예상하지 못한 오류 id=%s", message_id)
                try:
                    await self._finish(
                        await self.messages.fail(
                            message_id, "internal_error", PENDING_STATUSES
                        )
                    )
                except Exception:
                    logger.exception("채팅 실패 처리도 실패 id=%s", message_id)


# 앱 전체에서 하나를 쓴다. main.py의 lifespan이 시작하고 멈춘다.
chat_worker = ChatWorker(ChatMessageRepository(), publisher)


def get_chat_worker() -> ChatWorker:
    return chat_worker


ChatWorkerDep = Annotated[ChatWorker, Depends(get_chat_worker)]
