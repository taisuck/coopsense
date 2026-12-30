"""로그 한 건을 DB에 저장할 모양으로 바꾼다. 예외 원문은 넣지 않는다. 설계는 docs/admin-logs.md"""

import logging
import os
import sysconfig
import traceback
from collections.abc import Mapping
from contextvars import ContextVar
from datetime import UTC, date, datetime, time
from pathlib import Path
from types import TracebackType
from typing import Any

from bson import ObjectId
from starlette.types import ASGIApp, Receive, Scope, Send

FILE_ONLY_TEXT = "(서버 파일 참고)"
EXTERNAL_MESSAGE = "외부 라이브러리의 로그입니다. 내용은 서버 파일에서 확인하세요."  # 원문이 있을 수 있다.
UNHANDLED_MESSAGE = "처리하지 못한 예외"

MAX_MESSAGE = 1000
MAX_NAME = 200  # 로거 이름, 예외 종류, 파일, 경로
MAX_FUNCTION = 100
MAX_METHOD = 20
MAX_CAUSES = 5
# 위치가 이 둘의 합보다 많으면 가운데를 뺀다.
HEAD_FRAMES = 5
TAIL_FRAMES = 25

PROJECT_ROOT = Path(__file__).resolve().parents[2]
STDLIB_DIR = Path(sysconfig.get_path("stdlib")).resolve()

# 문장에 그대로 남겨도 되는 값
PLAIN_TYPES = (str, int, float, type(None), ObjectId, date, time)

# 지금 처리하는 요청의 (메서드, 경로)
request_info: ContextVar[tuple[str, str] | None] = ContextVar(
    "request_info", default=None
)


class FileOnly:
    """로그 파일과 콘솔에만 남길 값. DB에는 값 대신 안내 글자를 남긴다.

    exc를 주면 DB에 그 예외의 종류와 위치를 저장한다. 파일에는 아무것도 더하지 않는다.
    """

    def __init__(self, value: object, exc: BaseException | None = None) -> None:
        self.value = value
        self.exc = exc

    def __str__(self) -> str:
        return str(self.value)

    def __repr__(self) -> str:
        return repr(self.value)


class RequestInfoMiddleware:
    """처리하지 못한 예외의 로그에 붙일 메서드와 경로를 기억한다."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        is_http = scope["type"] == "http"
        # uvicorn이 앱에서 돌아온 뒤에 기록하므로 값을 되돌리지 않는다.
        request_info.set((scope["method"], scope["path"]) if is_http else None)
        await self.app(scope, receive, send)


class _Label(str):
    """%r로 찍어도 따옴표가 붙지 않는 글자"""

    __repr__ = str.__str__


class _LabelDict(dict[Any, Any]):
    """%(name)s로 값을 꺼낼 수 있지만, 통째로 찍으면 내용이 나오지 않는 dict"""

    def __repr__(self) -> str:
        return "<dict>"


def is_app_logger(name: str) -> bool:
    """우리 코드의 로거인지"""
    return name == "app" or name.startswith("app.")


def build_entry(record: logging.LogRecord) -> dict[str, Any]:
    """service_logs 문서에서 `_id`를 뺀 것. record는 읽기만 한다."""
    exc = _find_exception(record)
    info = request_info.get()
    request = None
    if is_app_logger(record.name):
        message = _message(record)
    elif (
        record.name == "uvicorn.error" and record.exc_info and exc is not None and info
    ):
        message = UNHANDLED_MESSAGE
        method, path = info
        request = {"method": _cut(method, MAX_METHOD), "path": _cut(path, MAX_NAME)}
    else:
        message = EXTERNAL_MESSAGE
    return {
        "source": "api",
        "level": _level(record.levelno),
        "occurred_at": datetime.fromtimestamp(record.created, UTC),
        "logger": _cut(record.name, MAX_NAME),
        "message": _cut(message, MAX_MESSAGE),
        "location": _location(record.pathname, record.lineno, record.funcName),
        "exception": _exception(exc) if exc is not None else None,
        "request": request,
        "schema_version": 1,
    }


def _level(levelno: int) -> str:
    if levelno >= logging.CRITICAL:
        return "CRITICAL"
    if levelno >= logging.ERROR:
        return "ERROR"
    if levelno >= logging.WARNING:
        return "WARNING"
    return "INFO" if levelno >= logging.INFO else "DEBUG"


def _cut(text: str, limit: int) -> str:
    """저장할 수 없는 글자를 ?로 바꾸고 길면 …로 줄인다."""
    text = text.encode("utf-8", "replace").decode("utf-8")
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _safe(value: object) -> object:
    """원문이 있을 수 있는 값을 안내 글자나 종류로 바꾼다."""
    if isinstance(value, FileOnly):
        return _Label(FILE_ONLY_TEXT)
    if isinstance(value, BaseException):
        return _Label(_type_name(value))
    if isinstance(value, PLAIN_TYPES):
        return value
    return _Label(f"<{_type_name(value)}>")


def _message(record: logging.LogRecord) -> str:
    template = str(_safe(record.msg))
    args = record.args
    if not args:
        return template
    try:
        if isinstance(args, Mapping):
            return template % _LabelDict({k: _safe(v) for k, v in args.items()})
        return template % tuple(_safe(arg) for arg in args)
    except (TypeError, ValueError, KeyError, OverflowError):
        # 인자의 수나 종류가 틀과 맞지 않음
        return template


def _find_exception(record: logging.LogRecord) -> BaseException | None:
    if record.exc_info and record.exc_info[1] is not None:
        return record.exc_info[1]
    args = record.args or ()
    values = [record.msg, *(args.values() if isinstance(args, Mapping) else args)]
    for value in values:
        if isinstance(value, FileOnly) and value.exc is not None:
            return value.exc
    return next((v for v in values if isinstance(v, BaseException)), None)


def _type_name(value: object) -> str:
    cls = type(value)
    if cls.__module__ == "builtins":
        return cls.__name__
    return f"{cls.__module__}.{cls.__name__}"


def _exception(exc: BaseException) -> dict[str, Any]:
    frames, omitted = _frames(exc.__traceback__)
    return {
        "type": _cut(_type_name(exc), MAX_NAME),
        "causes": [_cut(_type_name(cause), MAX_NAME) for cause in _causes(exc)],
        "frames": frames,
        "omitted_frames": omitted,
    }


def _causes(exc: BaseException) -> list[BaseException]:
    """원인이 된 예외. 바로 앞 원인부터"""
    chain = [exc]
    while len(chain) <= MAX_CAUSES:
        last = chain[-1]
        cause = last.__cause__
        if cause is None and not last.__suppress_context__:
            cause = last.__context__
        if cause is None and isinstance(last, BaseExceptionGroup):
            cause = last.exceptions[0]
        if cause is None or any(cause is seen for seen in chain):
            break
        chain.append(cause)
    return chain[1:]


def _frames(tb: TracebackType | None) -> tuple[list[dict[str, Any]], int]:
    """예외가 지나온 위치와 가운데에서 뺀 수. 예외가 난 곳이 마지막이다."""
    frames = [
        _location(frame.f_code.co_filename, line, frame.f_code.co_name)
        for frame, line in traceback.walk_tb(tb)
    ]
    omitted = max(len(frames) - HEAD_FRAMES - TAIL_FRAMES, 0)
    if omitted:
        frames = frames[:HEAD_FRAMES] + frames[-TAIL_FRAMES:]
    return frames, omitted


def _location(file: str, line: int | None, function: str | None) -> dict[str, Any]:
    return {
        "file": _short_path(file),
        "line": line or 0,
        "function": _cut(function or "", MAX_FUNCTION),
    }


def _short_path(file: str) -> str:
    """서버의 전체 경로를 빼고 프로젝트나 패키지부터 적는다."""
    path = file.replace("\\", "/")
    _, found, short = path.rpartition("site-packages/")
    if not found:
        short = path.rpartition("/")[2]
        for base in (PROJECT_ROOT, STDLIB_DIR):
            prefix = f"{base.as_posix()}/"
            # Windows는 경로의 대소문자를 구분하지 않는다.
            if os.path.normcase(path).startswith(os.path.normcase(prefix)):
                short = path[len(prefix) :]
                break
    return _cut(short[-MAX_NAME:], MAX_NAME)
