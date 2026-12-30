"""MQTT 브로커(Mosquitto) 접속.

- `MqttPublisher`: 서비스 계정으로 연결 하나를 유지하며 결과 알림을 publish 한다.
  브로커가 내려가 있어도 앱은 뜨고, 백그라운드에서 다시 접속한다. 보내지 못한 알림은 로그만 남긴다.
- `DynSecAdmin`: 관리자 계정으로 Dynamic Security 관리 명령을 보내고 응답을 받는다.
  가끔 쓰므로 명령마다 새로 접속한다.

주의: aiomqtt는 `loop.add_reader`를 쓰므로 Windows의 ProactorEventLoop에서는 접속하지 못한다.
Windows에서 브로커와 함께 개발하려면 `--reload`로 실행한다 (uvicorn이 SelectorEventLoop를 쓴다).
"""

import asyncio
import contextlib
import json
import logging
import secrets
import ssl
from typing import Annotated, Any

import aiomqtt
from fastapi import Depends

from app.core.config import settings
from app.core.log_entry import FileOnly

logger = logging.getLogger(__name__)

CONTROL_TOPIC = "$CONTROL/dynamic-security/v1"
RESPONSE_TOPIC = f"{CONTROL_TOPIC}/response"

# 발송 대기열 크기. 발송 작업이 꺼내 가기 전까지 쌓이는 알림 수이며, 넘으면 버리고 로그를 남긴다.
# 브로커에 연결되지 않은 동안에는 꺼낸 알림을 바로 버린다 (재접속 후 다시 보내지 않음, 원본은 DB).
OUTBOX_SIZE = 1000
# publish 한 건의 PUBACK을 기다리는 시간(초)
PUBLISH_TIMEOUT_SECONDS = 10
# 재접속 간격(초). 실패할 때마다 두 배로 늘리되 최대값을 넘지 않는다.
RECONNECT_MIN_SECONDS = 2
RECONNECT_MAX_SECONDS = 60


class BrokerError(Exception):
    """브로커에 접속하지 못했거나 관리 명령이 실패·시간 초과됨"""


def user_topic(user_id: str) -> str:
    """사용자의 채팅 결과 토픽"""
    return f"{settings.mqtt_topic_prefix}/users/{user_id}/chat"


def _client_identifier(kind: str) -> str:
    """API 쪽 MQTT client ID. 같은 계정으로 여러 연결이 생겨도 서로 끊지 않게 난수를 붙인다."""
    return f"coopsense-api-{kind}-{secrets.token_hex(6)}"


def _tls_context() -> ssl.SSLContext | None:
    """MQTT_TLS가 켜져 있으면 인증서와 호스트 이름을 검증하는 TLS 설정, 아니면 None(평문)."""
    return ssl.create_default_context() if settings.mqtt_tls else None


class MqttPublisher:
    """서비스 계정 연결을 유지하고, 맡은 알림을 받은 순서대로 publish 한다."""

    def __init__(self) -> None:
        self._outbox: asyncio.Queue[tuple[str, bytes]] | None = None
        self._client: aiomqtt.Client | None = None
        self._tasks: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        """백그라운드 접속·발송 작업을 시작한다. 브로커에 접속하지 못해도 예외를 내지 않는다."""
        self._outbox = asyncio.Queue(maxsize=OUTBOX_SIZE)
        self._tasks = [
            asyncio.create_task(self._connect_loop(), name="mqtt-connect"),
            asyncio.create_task(self._send_loop(), name="mqtt-send"),
        ]

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []
        self._outbox = None
        self._client = None

    def publish(self, topic: str, payload: bytes) -> None:
        """알림을 발송 대기열에 넣고 바로 돌아온다. 실패는 로그로만 남긴다."""
        if self._outbox is None:
            logger.warning("MQTT 발송기가 시작되지 않아 알림을 버림 topic=%s", topic)
            return
        try:
            self._outbox.put_nowait((topic, payload))
        except asyncio.QueueFull:
            logger.warning("MQTT 발송 대기열이 가득 차 알림을 버림 topic=%s", topic)

    async def _connect_loop(self) -> None:
        delay = RECONNECT_MIN_SECONDS
        while True:
            try:
                async with aiomqtt.Client(
                    settings.mqtt_host,
                    settings.mqtt_port,
                    username=settings.mqtt_username or None,
                    password=settings.mqtt_password or None,
                    identifier=_client_identifier("publisher"),
                    clean_session=True,
                    tls_context=_tls_context(),
                ) as client:
                    self._client = client
                    delay = RECONNECT_MIN_SECONDS
                    logger.info(
                        "MQTT 브로커 접속 %s",
                        FileOnly(f"{settings.mqtt_host}:{settings.mqtt_port}"),
                    )
                    # 구독은 없지만, 연결이 끊기면 이 반복이 MqttError를 낸다.
                    async for _ in client.messages:
                        pass
            except (aiomqtt.MqttError, OSError) as exc:
                logger.warning(
                    "MQTT 브로커 연결 실패 또는 끊김 (%s초 뒤 재시도): %r", delay, exc
                )
            except asyncio.CancelledError:
                raise
            except Exception:
                # 예상하지 못한 오류도 재접속을 멈추지 않는다.
                logger.exception("MQTT 브로커 연결 중 오류 (%s초 뒤 재시도)", delay)
            finally:
                self._client = None
            await asyncio.sleep(delay)
            delay = min(delay * 2, RECONNECT_MAX_SECONDS)

    async def _send_loop(self) -> None:
        assert self._outbox is not None
        outbox = self._outbox
        while True:
            topic, payload = await outbox.get()
            client = self._client
            if client is None:
                logger.warning(
                    "MQTT 브로커에 연결되지 않아 알림을 버림 topic=%s", topic
                )
                continue
            try:
                await client.publish(
                    topic, payload, qos=1, timeout=PUBLISH_TIMEOUT_SECONDS
                )
            except (aiomqtt.MqttError, OSError) as exc:
                logger.warning("MQTT 알림 발송 실패 topic=%s: %r", topic, exc)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("MQTT 알림 발송 중 오류 topic=%s", topic)
            else:
                logger.debug("MQTT 알림 발송 topic=%s", topic)


class DynSecAdmin:
    """Mosquitto Dynamic Security 관리 명령"""

    async def execute(self, commands: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """명령을 한 번에 보내고 명령마다 응답을 같은 순서로 돌려준다.

        응답에 `error`가 있는지는 호출자가 본다. 접속 실패, 시간 초과
        (MQTT_ADMIN_TIMEOUT_SECONDS), 응답 누락은 BrokerError.
        명령에는 비밀번호가 들어 있으므로 내용을 로그에 남기지 않는다.
        """
        tagged = [{**cmd, "correlationData": secrets.token_hex(8)} for cmd in commands]
        wanted = {cmd["correlationData"] for cmd in tagged}
        found: dict[str, dict[str, Any]] = {}
        try:
            async with asyncio.timeout(settings.mqtt_admin_timeout_seconds):
                async with aiomqtt.Client(
                    settings.mqtt_host,
                    settings.mqtt_port,
                    username=settings.mqtt_admin_username or None,
                    password=settings.mqtt_admin_password or None,
                    identifier=_client_identifier("admin"),
                    clean_session=True,
                    tls_context=_tls_context(),
                ) as client:
                    await client.subscribe(RESPONSE_TOPIC, qos=1)
                    await client.publish(
                        CONTROL_TOPIC,
                        json.dumps({"commands": tagged}).encode(),
                        qos=1,
                    )
                    async for message in client.messages:
                        for response in _parse_responses(message.payload):
                            key = response.get("correlationData")
                            if key in wanted:
                                found[key] = response
                        if len(found) == len(wanted):
                            break
        except TimeoutError as exc:
            raise BrokerError("관리 명령 응답 시간 초과") from exc
        except Exception as exc:
            raise BrokerError(f"관리 명령 실패: {exc!r}") from exc
        return [found[cmd["correlationData"]] for cmd in tagged]


def _parse_responses(payload: Any) -> list[dict[str, Any]]:
    """관리 명령 응답 메시지에서 responses 목록을 꺼낸다. 형식이 다르면 빈 목록."""
    with contextlib.suppress(ValueError, TypeError, AttributeError):
        data = json.loads(payload)
        responses = data.get("responses")
        if isinstance(responses, list):
            return [r for r in responses if isinstance(r, dict)]
    return []


# 앱 전체에서 하나씩 쓴다. 테스트는 이 객체의 메서드를 가짜로 바꾼다.
publisher = MqttPublisher()
dynsec = DynSecAdmin()


def get_dynsec() -> DynSecAdmin:
    return dynsec


DynSecDep = Annotated[DynSecAdmin, Depends(get_dynsec)]
