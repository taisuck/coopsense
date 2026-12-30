"""로그를 메모리 대기열에 모아 뒤에서 DB에 저장한다. 설계는 docs/admin-logs.md 6~7장"""

import asyncio
import logging
import threading
import time
from collections import deque
from collections.abc import Awaitable, Callable
from typing import Any

from bson import ObjectId
from pymongo.errors import DuplicateKeyError, PyMongoError, WriteError

from app.core.log_entry import build_entry, is_app_logger

# 이 로거와 pymongo의 로그는 대기열에 넣지 않는다. 넣으면 저장 실패가 새 로그를 만든다.
logger = logging.getLogger(__name__)

QUEUE_LIMIT = 1000
# INFO와 DEBUG는 여기까지만 쌓아, DB가 멈춰도 경고와 오류의 자리를 남긴다.
LOW_LEVEL_LIMIT = 500
LOW_LEVELS = ("DEBUG", "INFO")
POLL_SECONDS = 1
RETRY_SECONDS = 5
REPORT_SECONDS = 60
STOP_TIMEOUT_SECONDS = 5

type Entry = dict[str, Any]


class LogStore:
    """로그 대기열과 저장 작업. 넣기는 어느 스레드에서나 할 수 있다."""

    def __init__(self) -> None:
        # 잠근 동안 같은 스레드가 로그를 남길 수 있어 RLock을 쓴다.
        self._lock = threading.RLock()
        self._queue: deque[Entry] = deque()
        self._dropped = 0
        self._closed = False
        self._save: Callable[[Entry], Awaitable[None]] | None = None
        self._task: asyncio.Task[None] | None = None
        self._reported_at: float | None = None

    def put(self, entry: Entry) -> None:
        """대기열에 넣고 바로 돌아온다. 가득 찼으면 버리고 수만 센다."""
        with self._lock:
            if self._closed:
                return
            limit = LOW_LEVEL_LIMIT if entry["level"] in LOW_LEVELS else QUEUE_LIMIT
            if len(self._queue) >= limit:
                self._dropped += 1
                return
            # 잠금 안에서 만들어 대기열의 순서와 ID의 순서를 같게 한다.
            self._queue.append({"_id": ObjectId(), **entry})

    def start(self, save: Callable[[Entry], Awaitable[None]]) -> None:
        """저장 작업을 시작한다. 그 전에 쌓인 로그도 저장한다."""
        self._save = save
        self._closed = False
        self._task = asyncio.create_task(self._run(), name="log-store")

    async def stop(self) -> None:
        """남은 로그를 저장하고 대기열을 닫는다. 오래 걸리면 기다리지 않는다."""
        try:
            async with asyncio.timeout(STOP_TIMEOUT_SECONDS):
                if self._task is not None:
                    self._task.cancel()
                    await asyncio.wait([self._task])
                    await self._drain()
        except Exception as exc:  # noqa: BLE001 - 종료를 막지 않는다.
            self._report("종료 전에 로그를 DB에 모두 저장하지 못함", exc)
        self._task = None
        with self._lock:
            self._queue.clear()
            self._dropped = 0
            self._closed = True

    async def _run(self) -> None:
        while True:
            delay = POLL_SECONDS
            try:
                await self._drain()
            except Exception as exc:  # noqa: BLE001 - 저장 작업은 멈추지 않는다.
                self._report("로그를 DB에 저장하지 못함", exc)
                delay = RETRY_SECONDS
            await asyncio.sleep(delay)

    async def _drain(self) -> None:
        assert self._save is not None
        while (entry := self._head()) is not None:
            try:
                await self._save(entry)
            except DuplicateKeyError:
                pass  # 앞의 시도에서 이미 저장됨
            except Exception as exc:
                if isinstance(exc, PyMongoError) and not isinstance(exc, WriteError):
                    raise  # DB 문제. 그대로 두고 나중에 다시 한다.
                self._report("저장할 수 없는 로그 한 건을 버림", exc)
            self._pop()  # 저장했거나 버린 뒤에만 꺼낸다.

    def _head(self) -> Entry | None:
        """맨 앞의 로그. 비었는데 버린 로그가 있으면 그 수를 알리는 로그를 넣는다."""
        with self._lock:
            if not self._queue and self._dropped:
                record = logger.makeRecord(
                    logger.name,
                    logging.WARNING,
                    __file__,
                    0,
                    "저장하지 못한 로그 %d건",
                    (self._dropped,),
                    None,
                    func="_head",
                )
                self._dropped = 0
                self.put(build_entry(record))
            return self._queue[0] if self._queue else None

    def _pop(self) -> None:
        with self._lock:
            self._queue.popleft()

    def _report(self, text: str, exc: Exception) -> None:
        """실패를 파일과 콘솔에 남긴다. 종류를 가리지 않고 REPORT_SECONDS에 한 번이다."""
        now = time.monotonic()
        if self._reported_at is not None and now - self._reported_at < REPORT_SECONDS:
            return
        self._reported_at = now
        logger.warning(
            "%s (대기 %d건, 버림 %d건): %r", text, len(self._queue), self._dropped, exc
        )


class LogStoreHandler(logging.Handler):
    """로그를 DB 저장 대기열에 넣는다.

    level은 우리 코드(app.*)의 기준이다. 외부 라이브러리는 문장을 저장하지 않으므로
    WARNING 이상만 넣는다.
    """

    def __init__(self, store: LogStore, level: int = logging.WARNING) -> None:
        super().__init__(level)
        self.store = store

    def emit(self, record: logging.LogRecord) -> None:
        if record.name in (logger.name, "pymongo") or record.name.startswith(
            "pymongo."
        ):
            return
        if record.levelno < logging.WARNING and not is_app_logger(record.name):
            return
        try:
            self.store.put(build_entry(record))
        except Exception:  # noqa: BLE001 - 로그 때문에 요청이 실패하면 안 된다.
            self.handleError(record)


# 앱 전체에서 하나를 쓴다. main.py의 lifespan이 시작하고 멈춘다.
log_store = LogStore()
