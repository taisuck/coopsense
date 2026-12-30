"""로그 설정. 콘솔과 날짜별 로그 파일에 함께 남기고, WARNING 이상은 DB에도 저장한다.

로그 파일은 `{log_dir}/coopsense-YYYY-MM-DD.log` (KST 기준 날짜)이고,
날짜가 바뀌면 다음 기록부터 새 파일에 쓴다.
"""

# 표준 라이브러리
import logging
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

# 내부 모듈
from app.core.log_store import LogStoreHandler, log_store

# 한국은 서머타임이 없으므로 고정 오프셋으로 충분하다. (Windows에 tzdata가 없어도 동작)
KST = timezone(timedelta(hours=9), "KST")

LOG_FORMAT = "%(asctime)s %(levelname)s [%(name)s] %(message)s"
FILE_PREFIX = "coopsense"

# uvicorn은 자기 로거에 핸들러를 따로 달고 root로 전파하지 않으므로 직접 붙인다.
UVICORN_LOGGERS = ("uvicorn", "uvicorn.access")

# log_level은 우리 코드(app.*)에만 적용한다. 외부 라이브러리는 INFO 이상만 남긴다.
# (pymongo 등의 DEBUG 로그는 양이 많고, 쿼리 내용·사용자 정보까지 남긴다.)
APP_LOGGER = "app"


class KSTFormatter(logging.Formatter):
    """시각을 KST로 찍는다. 예: 2026-12-10T09:00:00.123+09:00"""

    def formatTime(self, record: logging.LogRecord, datefmt: str | None = None) -> str:
        t = datetime.fromtimestamp(record.created, KST)
        return t.strftime(datefmt) if datefmt else t.isoformat(timespec="milliseconds")


class DailyFileHandler(logging.FileHandler):
    """KST 날짜별 파일에 기록한다. 날짜가 바뀌면 다음 기록부터 새 파일을 연다.

    파일 이름을 바꾸는(rotate) 방식이 아니므로, 다른 프로세스가 파일을 열고 있는
    Windows에서도 실패하지 않는다.
    """

    def __init__(self, log_dir: str | Path, prefix: str = FILE_PREFIX) -> None:
        self.log_dir = Path(log_dir)
        self.prefix = prefix
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self.current_date = self._today()
        super().__init__(self._path(self.current_date), encoding="utf-8", delay=True)

    def _today(self) -> date:
        return datetime.now(KST).date()

    def _path(self, day: date) -> Path:
        return self.log_dir / f"{self.prefix}-{day.isoformat()}.log"

    def emit(self, record: logging.LogRecord) -> None:
        day = datetime.fromtimestamp(record.created, KST).date()
        if day != self.current_date:
            self.acquire()
            try:
                if day != self.current_date:
                    self.close()
                    self.current_date = day
                    self.baseFilename = str(self._path(day).resolve())
            finally:
                self.release()
        super().emit(record)


def setup_logging(level: str, log_dir: str | Path) -> None:
    """root 로거와 uvicorn 로거에 콘솔·날짜별 파일·DB 핸들러를 단다.

    여러 번 불러도 이전에 단 핸들러를 바꿔 끼우므로 중복 기록되지 않는다.
    """
    formatter = KSTFormatter(LOG_FORMAT)

    file_handler = DailyFileHandler(log_dir)
    file_handler.setFormatter(formatter)
    file_handler.set_name("coopsense-file")

    console_handler = logging.StreamHandler(sys.stderr)
    console_handler.setFormatter(formatter)
    console_handler.set_name("coopsense-console")

    # 예외 원문은 빼고 저장한다. 앱이 DB에 연결할 때까지는 대기열에 쌓인다.
    app_level = logging.getLevelNamesMapping()[level.upper()]
    db_handler = LogStoreHandler(log_store, app_level)
    db_handler.set_name("coopsense-db")

    root = logging.getLogger()
    _replace_handlers(root, [console_handler, file_handler, db_handler])
    root.setLevel(max(app_level, logging.INFO))
    logging.getLogger(APP_LOGGER).setLevel(app_level)

    # uvicorn 로거는 콘솔 출력을 uvicorn이 이미 하므로 파일만 더한다.
    for name in UVICORN_LOGGERS:
        _replace_handlers(logging.getLogger(name), [file_handler])
    # uvicorn.error도 여기로 전달된다. uvicorn.access는 INFO뿐이고 외부의 INFO는 저장하지 않으므로 달지 않는다.
    _replace_handlers(logging.getLogger("uvicorn"), [db_handler])


def _replace_handlers(logger: logging.Logger, handlers: list[logging.Handler]) -> None:
    """이 모듈이 전에 단 핸들러를 떼고 새 핸들러를 단다. 다른 핸들러는 그대로 둔다."""
    names = {h.get_name() for h in handlers}
    for h in list(logger.handlers):
        if h.get_name() in names:
            logger.removeHandler(h)
            h.close()
    for h in handlers:
        logger.addHandler(h)
