from datetime import datetime
from typing import ClassVar, Literal

from beanie import Document
from pydantic import BaseModel
from pymongo import ASCENDING, IndexModel

LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]

# 로그 보관 기간. 인덱스 옵션이라 바꾸려면 collMod가 필요하므로 설정 키로 두지 않는다.
LOG_TTL_SECONDS = 30 * 24 * 60 * 60


class LogLocation(BaseModel):
    """코드 위치. 서버의 전체 경로는 넣지 않는다."""

    file: str
    line: int
    function: str


class LogException(BaseModel):
    """예외의 종류와 위치. 예외 문구는 없다."""

    type: str
    # 바로 앞 원인이 처음이다.
    causes: list[str]
    # 예외가 난 곳이 마지막이다.
    frames: list[LogLocation]
    # 가운데에서 줄인 위치의 수
    omitted_frames: int = 0


class LogRequest(BaseModel):
    """처리하지 못한 예외가 난 요청. 쿼리 문자열은 없다."""

    method: str
    path: str


class ServiceLog(Document):
    """API의 LOG_LEVEL 이상 로그. 문서는 app/core/log_entry.py가 만든다."""

    source: str
    level: LogLevel
    occurred_at: datetime
    logger: str
    message: str
    location: LogLocation
    exception: LogException | None = None
    request: LogRequest | None = None
    schema_version: int = 1

    class Settings:
        name = "service_logs"
        indexes: ClassVar = [
            # 30일 지난 로그 자동 삭제. 기간 필터에도 쓴다.
            IndexModel(
                [("occurred_at", ASCENDING)],
                expireAfterSeconds=LOG_TTL_SECONDS,
                name="occurred_at_ttl",
            ),
        ]
