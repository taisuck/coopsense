import logging
from datetime import datetime
from pathlib import Path

import pytest

from app.core.logger import (
    APP_LOGGER,
    KST,
    UVICORN_LOGGERS,
    DailyFileHandler,
    setup_logging,
)


def make_record(msg: str, created: datetime) -> logging.LogRecord:
    record = logging.LogRecord("test", logging.INFO, __file__, 0, msg, None, None)
    record.created = created.timestamp()
    return record


def test_daily_file_handler_switches_file_by_kst_date(tmp_path: Path) -> None:
    handler = DailyFileHandler(tmp_path)
    handler.setFormatter(logging.Formatter("%(message)s"))
    try:
        handler.emit(make_record("첫째 날", datetime(2026, 12, 10, 23, 59, tzinfo=KST)))
        # UTC로는 아직 12월 10일이지만 KST로는 11일이다.
        handler.emit(make_record("둘째 날", datetime(2026, 12, 11, 0, 1, tzinfo=KST)))
    finally:
        handler.close()

    assert (tmp_path / "coopsense-2026-12-10.log").read_text(
        encoding="utf-8"
    ) == "첫째 날\n"
    assert (tmp_path / "coopsense-2026-12-11.log").read_text(
        encoding="utf-8"
    ) == "둘째 날\n"


@pytest.fixture
def restore_logging() -> object:
    """setup_logging이 바꾼 로거 상태를 테스트 뒤에 되돌린다."""
    names = ["", *UVICORN_LOGGERS, APP_LOGGER]
    saved = {
        n: (logging.getLogger(n).handlers[:], logging.getLogger(n).level) for n in names
    }
    yield
    for n, (handlers, level) in saved.items():
        lg = logging.getLogger(n)
        for h in lg.handlers[:]:
            if h not in handlers:
                lg.removeHandler(h)
                h.close()
        for h in handlers:
            if h not in lg.handlers:
                lg.addHandler(h)
        lg.setLevel(level)


def test_setup_logging_writes_app_and_uvicorn_logs(
    tmp_path: Path, restore_logging: object
) -> None:
    setup_logging("info", tmp_path)
    setup_logging("info", tmp_path)  # 두 번 불러도 중복 기록되지 않는다.

    logging.getLogger("app.test").info("앱 로그")
    logging.getLogger("app.test").debug("디버그는 남지 않음")
    logging.getLogger("uvicorn.access").info("GET /api/v1/stocks 200")
    setup_logging("debug", tmp_path)
    logging.getLogger("app.test").debug("앱 디버그")
    logging.getLogger("pymongo.command").debug("pymongo 디버그")
    logging.getLogger("httpcore2.connection").debug("httpcore2 디버그")

    today = datetime.now(KST).date().isoformat()
    text = (tmp_path / f"coopsense-{today}.log").read_text(encoding="utf-8")
    assert text.count("앱 로그") == 1
    assert "INFO [app.test] 앱 로그" in text
    assert "디버그는 남지 않음" not in text
    assert "GET /api/v1/stocks 200" in text
    assert "앱 디버그" in text
    # 외부 라이브러리 DEBUG는 남기지 않는다.
    assert "pymongo 디버그" not in text
    assert "httpcore2 디버그" not in text
    assert "+09:00" in text  # KST 시각
