# 관리자 로그 조회 설계

> 상태: **구현됨 (2026-12-30, #59)**. 500 오류에는 실제 경로를 저장한다.
> 기획서: `docs/prd/59-admin-logs.md`, 화면 명세: `docs/ui/59-admin-logs.md`
> API 계약: `docs/openapi-admin.yml`의 `admin-logs`, 컬렉션: `docs/database.md`의 `service_logs`

표기: **[사실]** 코드나 설치된 패키지의 소스에서 확인함(실행한 것은 아니다) / **[추정]** 실행해 봐야 안다. 표시가 없으면 이 문서의 결정이다. "전과 같다"는 #59 이전과 같다는 뜻이다.

## 1. 구조

```
logger.warning(...) ─┬─▶ 콘솔, 파일 핸들러 (전과 같음)
                     └─▶ LogStoreHandler ─ 원문을 뺀 dict ─▶ 대기열(메모리, 1,000건)
                                                               │ 저장 작업 하나, 1초마다
                                                               ▼
관리자 화면 ◀─ GET /api/v1/admin/logs ◀─────────────── service_logs (30일)
```

| 파일 (`app/`) | 할 일 |
| ------------- | ----- |
| `core/log_entry.py` | `FileOnly`, 로그 한 건을 DB용 dict로 바꾸는 `build_entry`, `RequestInfoMiddleware` |
| `core/log_store.py` | `LogStoreHandler`, 대기열과 저장 작업 `LogStore`, 전역 객체 `log_store` |
| `core/logger.py` | `setup_logging`에서 `LogStoreHandler`를 단다 |
| `core/database.py` | `init_db()`가 `ServiceLog`를 초기화한다 |
| `main.py` | lifespan에서 저장 작업을 시작하고 멈춘다. 미들웨어와 라우터를 단다 |
| `routers/admin_logs/` | `models.py`(`ServiceLog`), `repository.py`, `service.py`, `schemas.py`, `router.py` |
| 4장의 호출 7곳 | `FileOnly`로 감쌌다 |

화면은 `manage/src/pages/logs/`에 있고, 메뉴는 "운영 › 로그"(`/operations/logs`)다.

- `core/log_store.py`는 `app`에서 `core/log_entry.py`만, `core/log_entry.py`는 아무것도 import하지 않는다. 저장 함수는 lifespan이 넘긴다(7장). DB 접근은 `LogRepository`에만 있다.
- 저장 기준은 환경 변수 `LOG_LEVEL`이다(7장). 상한과 간격은 코드 상수다. 새 패키지는 없다.

## 2. 원문 분리

### 2.1 방법: 값을 `FileOnly`로 감싼다

로그를 남기는 쪽은 파일에만 쓸 값을 감싸기만 한다.

```python
class FileOnly:
    """로그 파일과 콘솔에만 남길 값. DB에는 값 대신 안내 글자를 남긴다.

    exc를 주면 DB에 그 예외의 종류와 위치를 저장한다. 파일에는 아무것도 더하지 않는다.
    """

    def __init__(self, value: object, exc: BaseException | None = None) -> None: ...
    def __str__(self) -> str: return str(self.value)
    def __repr__(self) -> str: return repr(self.value)
```

- 파일, 콘솔, pytest의 `caplog`는 `%s`로 원래 값을 그대로 찍는다. **감싸도 출력이 한 글자도 달라지지 않는다.** 포맷터를 고칠 필요가 없다.
- `%s`, `%r`, `%.500s`에 쓸 수 있다. `%d`와 f-string에는 쓰지 않는다. f-string에 넣으면 원문이 그대로 DB에 저장된다.
- `extra`로 넘기는 방법은 고르지 않았다. 포맷터 두 개를 고쳐야 하고, `caplog.text`를 보는 기존 시험에서 내용이 사라진다.

### 2.2 DB 문장 만들기

핸들러는 `record.getMessage()`를 쓰지 않는다. 인자를 아래처럼 바꾼 **새 튜플**로 문장을 따로 만든다.

| 인자의 종류 (위에서부터 먼저 맞는 것) | DB 문장에 남는 것 |
| ------------------------------------- | ----------------- |
| `FileOnly` | `(서버 파일 참고)` |
| 예외 객체 | 예외 종류. 예: `httpx.ConnectError` |
| 문자열, 숫자, 참/거짓, None, ObjectId, 날짜와 시각 | 그대로 |
| 그 밖 (목록, dict, 응답 객체 등) | `<종류 이름>`. 안에 예외나 원문이 있을 수 있다 |

- 바꾼 글자는 `%r`로 찍어도 따옴표가 붙지 않는 `str` 하위 클래스로 만든다.
- 인자가 dict 하나인 경우(`%(name)s`)도 값마다 같은 규칙을 쓴다. 이 dict를 `%s`나 `%r`로 통째로 찍으면 `<dict>`만 남는다. 안의 문자열에 원문이 있을 수 있기 때문이다.
- `logger.error(exc)`처럼 문장 자체가 문자열이 아니면 문장에도 같은 규칙을 쓴다.
- 인자의 수나 종류가 틀과 맞지 않으면 틀(`record.msg`)만 저장한다. `FileOnly`를 `%d`에 넣은 경우도 같다.
- 1,000자를 넘으면 999자와 `…`로 줄인다. 저장할 수 없는 글자(짝이 없는 surrogate)는 `?`로 바꾼다.
- **막지 못하는 것**: f-string이나 `str(exc)`처럼 미리 문자열로 바꾼 원문. 코드 리뷰에서 본다.

**다른 핸들러에 영향 없음**: 핸들러는 `record`를 읽기만 한다. `msg`, `args`, `exc_info`, `exc_text`에 쓰지 않는다. dict는 `emit` 안에서 바로 만들므로 대기열이 예외 객체를 붙잡지 않는다.

### 2.3 우리 코드와 외부 로거

| 로거 이름 | 문장 |
| --------- | ---- |
| `app`이거나 `app.`으로 시작 | 2.2의 문장 |
| `uvicorn.error`이고 처리하지 못한 예외 (5장) | `처리하지 못한 예외` |
| 그 밖 (uvicorn, 라이브러리, root 로거) | `외부 라이브러리의 로그입니다. 내용은 서버 파일에서 확인하세요.` |

### 2.4 예외 항목

예외는 `record.exc_info` → `FileOnly`의 `exc` → 문장(`record.msg`)과 인자 가운데 첫 예외 객체의 순서로 찾는다. 그래서 `%r`로 예외만 넘기던 곳도 고치지 않고 종류와 위치가 저장된다.

- **종류**: `모듈.이름`. 내장 예외는 이름만 쓴다(`KeyError`). 200자까지.
- **원인**: 파이썬의 오류 출력과 같은 규칙으로 따라간다. `__cause__`가 있으면 그것, 없고 `__suppress_context__`가 거짓이면 `__context__`. 바로 앞 원인부터 5개까지. 같은 예외가 다시 나오면 멈춘다. `ExceptionGroup`은 원인이 없으면 첫 예외를 원인으로 본다.
- **위치**: 맨 바깥 예외의 것만 저장한다. `traceback.walk_tb`로 파일, 줄, 함수만 읽는다. 변수 값과 소스 줄은 읽지 않는다.
  - 순서는 호출 순서다. **예외가 난 곳이 마지막**이다.
  - 30개를 넘으면 앞 5개와 뒤 25개만 남기고, 뺀 수를 `omitted_frames`에 적는다.
- **파일 이름**: `site-packages/` 뒤 → 프로젝트 루트 기준(`app/...`) → 표준 라이브러리 폴더 기준(`asyncio/...`) 순서로 먼저 맞는 것을 쓴다. 개발 환경에서는 `.venv`가 루트 안에 있어 이 순서여야 한다. 모두 아니면 파일 이름만 쓴다. 구분자는 `/`다. Windows에서는 폴더를 비교할 때 대소문자를 구분하지 않는다. 200자를 넘으면 뒷부분을 남긴다.

## 3. 저장하는 문서

```json
{
  "_id": "ObjectId",
  "source": "api",
  "level": "WARNING",
  "occurred_at": "2026-12-30T05:03:22.123Z",
  "logger": "app.routers.stock_prices.repository",
  "message": "VM query 호출 실패: ConnectError httpx.ConnectError",
  "location": { "file": "app/routers/stock_prices/repository.py", "line": 390, "function": "_post" },
  "exception": {
    "type": "httpx.ConnectError",
    "causes": ["httpcore.ConnectError", "OSError"],
    "frames": [{ "file": "app/routers/stock_prices/repository.py", "line": 386, "function": "_post" }],
    "omitted_frames": 0
  },
  "request": null,
  "schema_version": 1
}
```

- 필드 표와 인덱스는 `docs/database.md`에 있다.
- `level`은 숫자로 정한다. 50 이상은 CRITICAL, 40 이상은 ERROR, 30 이상은 WARNING, 20 이상은 INFO, 나머지는 DEBUG다.
- `occurred_at`은 `record.created`를 UTC로 바꾼 값이다. 파일 로그와 1/1000초까지 같다.
- **크기**: 보통 1~3KB다. 모든 항목이 상한까지 차도 50KB 안이다 (한글 1,000자 약 3KB, 위치 30개 × 최대 약 1.2KB, 나머지). MongoDB의 한 문서 상한 16MB와 거리가 멀다.

## 4. 13곳의 호출

원문이 섞이던 곳이다. 줄 번호는 구현한 뒤의 것이라 기획서 4.3의 번호와 조금 다르다.

**고친 7곳**. `logger.warning(` 뒤만 적는다.

| 자리 (`app/routers/`) | 바꾼 호출 | DB 문장 |
| --------------------- | --------- | ------- |
| `chat/worker.py` 142 | `"채팅 처리 실패 id=%s code=%s: %s\n%s", message_id, code, type(exc).__name__, FileOnly("".join(traceback.format_tb(exc.__traceback__)), exc)` | `채팅 처리 실패 id=… code=internal_error: ValueError` + 줄바꿈 + `(서버 파일 참고)` |
| `chat/service.py` 167 | `"MQTT 역할 생성 실패 role=%s: %s", role, FileOnly(role_error)` | `MQTT 역할 생성 실패 role=…: (서버 파일 참고)` |
| `chat/service.py` 172 | `"MQTT 계정 생성 실패 username=%s: %s", FileOnly(username), FileOnly(client_error)` | `MQTT 계정 생성 실패 username=(서버 파일 참고): (서버 파일 참고)` |
| `chat/service.py` 284 | `"MQTT 계정 삭제 실패 username=%s: %s", FileOnly(name), FileOnly(error)` | 위와 같은 모양 |
| `chat/service.py` 294 | `"MQTT 역할 삭제 실패 role=%s: %s", role, FileOnly(error)` | `MQTT 역할 삭제 실패 role=…: (서버 파일 참고)` |
| `stock_prices/repository.py` 128 | `"VM 응답의 시각이 범위를 벗어남: %s", FileOnly(seconds, exc)` | `VM 응답의 시각이 범위를 벗어남: (서버 파일 참고)` |
| `stock_prices/repository.py` 401 | `"VM %s 오류 응답: %s %.500s", path, response.status_code, FileOnly(response.text)` | `VM query 오류 응답: 500 (서버 파일 참고)` |

**고치지 않은 6곳**. 예외 객체를 인자로 넘기므로 2.2와 2.4가 처리한다.

| 자리 | 호출 | DB 문장 |
| ---- | ---- | ------- |
| `chat/worker.py` 133 | `"채팅 처리 실패 id=%s code=%s: %r", message_id, code, exc, exc_info=True` | `채팅 처리 실패 id=… code=llm_unavailable: httpx.ConnectError` |
| `chat/broker.py` 115 | `"MQTT 브로커 연결 실패 또는 끊김 (%s초 뒤 재시도): %r", delay, exc` | `… (60초 뒤 재시도): aiomqtt.exceptions.MqttError` |
| `chat/broker.py` 144 | `"MQTT 알림 발송 실패 topic=%s: %r", topic, exc` | `MQTT 알림 발송 실패 topic=…: aiomqtt.exceptions.MqttError` |
| `chat/service.py` 273 | `"MQTT 계정·역할 삭제 실패 (계정 %d건, 역할 %d건): %s", …, exc` | `… (계정 1건, 역할 0건): app.routers.chat.broker.BrokerError` |
| `chat/service.py` 301 | `"MQTT 관리 명령 실패: %s", exc` | `MQTT 관리 명령 실패: app.routers.chat.broker.BrokerError` |
| `stock_prices/repository.py` 390 | `"VM %s 호출 실패: %s %s", path, type(exc).__name__, exc` | `VM query 호출 실패: ConnectError httpx.ConnectError` |

- `worker.py` 142는 원문을 파일에도 남기지 않는 곳이다. `FileOnly`에 `exc`를 넘겨도 파일에는 전처럼 위치 목록만 찍힌다.
- `BrokerError`의 문구에는 다른 예외의 원문이 들어 있다. 문구는 저장하지 않고, 원인의 종류는 `causes`에 남는다.
- `stock_prices/repository.py` 390의 DB 문장은 종류가 두 번 나온다. 파일의 글을 바꾸지 않으려고 그대로 두었다.
- 전부터 있던 나머지 17곳은 원문을 문장에 넣지 않아 고치지 않았다.

## 5. 처리하지 못한 예외 (500)

**[사실]** uvicorn 0.54.0은 앱에서 올라온 모든 예외(`BaseException`)를 `uvicorn.error`에 `exc_info`와 함께 한 번 남긴다. 요청마다 새 작업(task)을 만들고, 앱 호출과 이 기록을 **같은 작업 안에서** 한다.

### 방법: 새 로그를 남기지 않고 uvicorn의 기록에 요청 정보를 붙인다

```python
# app/core/log_entry.py
request_info: ContextVar[tuple[str, str] | None] = ContextVar("request_info", default=None)


class RequestInfoMiddleware:
    """처리하지 못한 예외의 로그에 붙일 메서드와 경로를 기억한다."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        is_http = scope["type"] == "http"
        request_info.set((scope["method"], scope["path"]) if is_http else None)
        await self.app(scope, receive, send)
```

- 핸들러는 `record.name == "uvicorn.error"`이고, 예외 정보가 있고, `request_info`가 있으면 "처리하지 못한 예외"로 저장한다. uvicorn의 문구에 기대지 않는다.
- 값을 되돌리지(`reset`) 않는다. uvicorn이 앱에서 돌아온 뒤에 기록하기 때문이다. 요청마다 새로 덮어쓴다.
- `main.py`에서 CORS **다음에** `add_middleware`로 단다. 나중에 단 것이 바깥이라 CORS에서 난 예외도 다룬다.
- `BaseHTTPMiddleware`나 `@app.middleware("http")`로 만들지 않는다. 다른 작업에서 돌면 값이 uvicorn까지 전해지지 않는다.

| 확인할 것 | 결과 |
| --------- | ---- |
| 한 건만 저장 | 원래 기록이 하나뿐이다. 우리가 더하는 기록이 없다 |
| 예외 재전달, 500 응답 | 예외를 잡지 않으므로 전과 같다 |
| 파일의 원문 | uvicorn의 기록이 전처럼 파일에 남는다 |
| 기존 시험 | `TestClient`에는 uvicorn이 없어 새 기록도 없다. `test_own_bug_is_not_hidden`은 그대로다 |

### 경로

- **실제 경로**(`scope["path"]`)를 저장한다. 쿼리 문자열은 `scope["query_string"]`에 따로 있어 들어가지 않는다 **[사실]**.
- 라우트 틀(`/admin/users/{user_id}`)은 쓰지 않는다. 어느 대상에서 났는지 알 수 없고, 라우트를 찾기 전의 예외에는 틀이 없다.
- 경로에 든 회원 ID, 키 ID, 종목 코드는 저장한다. 내부 ID는 기획서 4.3에서 허용했다.
- 200자를 넘으면 199자와 `…`로 줄인다. 메서드는 20자까지다. 없는 주소는 404라 저장되지 않는다.
- 한계: DB가 멈춘 때에는 형식을 검사하기 전에 예외가 날 수 있다. 그러면 호출한 사람이 경로에 적은 글이 200자까지 저장될 수 있다.

### 특별한 경우

| 경우 | 처리 |
| ---- | ---- |
| 응답을 시작한 뒤의 예외 | 같은 자리에서 uvicorn이 기록한다. 한 건이다. 연결을 끊는 동작도 전과 같다 |
| `/api/v1/mcp`에서 올라온 예외 | 같다. 경로는 `/api/v1/mcp`다 |
| MCP SDK가 안에서 잡은 예외 | SDK의 로거가 남기고 직접 응답한다. 외부 라이브러리의 로그로 저장된다. 메서드와 경로는 없다 |
| 접속한 쪽이 연결을 끊음 | uvicorn은 처리 작업을 취소하지 않는다 **[사실]**. 예외가 없으면 저장할 것도 없다 |
| 서버가 요청 작업을 취소함 | `CancelledError`도 uvicorn이 ERROR로 남기므로 한 건 저장된다. `--timeout-graceful-shutdown`을 쓸 때만 생기며 지금의 실행 명령에는 없다 |
| 응답 뒤 백그라운드 작업의 예외 | uvicorn까지 올라오면 같은 방법으로 한 건 저장된다 |

## 6. 대기열과 저장 작업

상수 (`log_store.py`): `QUEUE_LIMIT = 1000`, `LOW_LEVEL_LIMIT = 500`, `POLL_SECONDS = 1`, `RETRY_SECONDS = 5`, `REPORT_SECONDS = 60`, `STOP_TIMEOUT_SECONDS = 5`

### 6.1 넣기

- 대기열은 `collections.deque`와 `threading.RLock`이다. `asyncio.Queue`를 쓰지 않으므로 **어느 스레드에서나, 이벤트 루프가 없을 때도** 넣을 수 있다.
- `Lock`이 아니라 `RLock`이다. 잠근 동안 파이썬이 메모리를 정리하면서 같은 스레드가 로그를 남기면 `Lock`은 멈춘다. `RLock`은 이런 멈춤을 **대부분** 막는다.
  - 남는 경우: ObjectId를 만들 때 pymongo도 자기 잠금(`Lock`)을 잠깐 쓴다. 바로 그 안에서 메모리 정리가 로그를 남기면 멈출 수 있다. 아주 드물다. 코드만 보고 짐작한 것이고 재현하지는 않았다 **[추정]**.
- 잠금 안에서 `가득 찼는지 확인 → ObjectId 만들기 → 뒤에 붙이기`를 한 번에 한다. 그래서 대기열의 순서와 ID의 순서가 같다.
- 가득 찼으면 새 로그를 버리고 버린 수만 센다.
- INFO와 DEBUG는 대기열에 500건이 있으면 버린다. DB가 멈춘 동안 INFO가 자리를 다 채워 경고와 오류가 버려지는 일을 막는다 (#111).
- 넣지 않는 로거: `app.core.log_store`, `pymongo`와 `pymongo.*`. 핸들러의 맨 앞에서 거른다.
- `emit`에서 예외가 나면 `Handler.handleError`에 맡긴다. 표준 오류에만 찍히고 요청에는 영향이 없다.

### 6.2 꺼내기

저장 작업은 하나다. 1초마다 대기열을 비운다. 깨우는 신호를 두지 않는 까닭은 가장 단순하고 스레드 문제가 없기 때문이다. 로그는 최대 약 1초 늦게 화면에 나온다.

```python
async def _drain(self) -> None:
    while (entry := self._head()) is not None:
        try:
            await self._save(entry)          # insert 한 건
        except DuplicateKeyError:
            pass                             # 앞의 시도에서 이미 저장됨
        except Exception as exc:
            if isinstance(exc, PyMongoError) and not isinstance(exc, WriteError):
                raise                        # DB 문제. 그대로 두고 나중에 다시 한다
            self._report("저장할 수 없는 로그 한 건을 버림", exc)
        self._pop()                          # 저장했거나 버린 뒤에만 꺼낸다

async def _run(self) -> None:
    while True:
        delay = POLL_SECONDS
        try:
            await self._drain()
        except Exception as exc:
            self._report("로그를 DB에 저장하지 못함", exc)
            delay = RETRY_SECONDS
        await asyncio.sleep(delay)
```

- **한 건씩** 저장한다. 묶음 저장보다 느리지만 나쁜 한 건을 가려내기 쉽다. `DuplicateKeyError`는 `WriteError`의 하위 클래스라 먼저 잡는다 **[사실]**.
- 맨 앞 한 건은 저장이 끝날 때까지 대기열에 있다. 다시 시도할 때 같은 `_id`를 쓰므로 두 건이 되지 않는다.
- 버리는 한 건: 만들 수 없는 문서(`bson`의 오류, `DocumentTooLarge`)와 서버가 그 문서를 거절한 `WriteError`. 이 수는 "버린 수"에 넣지 않는다. 알림까지 거절되면 알림이 끝없이 생기기 때문이다.
- **버린 수 알리기**: `_head()`에서 대기열이 비었고 버린 수가 있으면, `저장하지 못한 로그 N건`을 WARNING 한 건으로 대기열에 넣고 수를 0으로 한다. 로거 이름은 `app.core.log_store`, 시각은 그때다. 다른 로그와 같은 길로 저장된다. 핸들러를 거치지 않으므로 `LOG_LEVEL=ERROR`여도 저장된다. 버린 수에는 INFO와 DEBUG도 들어 있다.
- `_report`는 `log_store` 로거의 WARNING으로 원문, 대기 수, 버린 수를 파일과 콘솔에 남긴다. 종류를 가리지 않고 모두 합쳐 1분에 한 번이다. 그래서 실패를 알린 지 1분이 안 되어 종료하면, 종료 때의 실패는 파일에 따로 남지 않는다. 시간은 `time.monotonic()`으로 잰다.
- 드라이버는 서버를 최대 30초 기다린 뒤 실패를 알린다(기본값). MongoDB가 멈추면 실제 재시도 간격은 약 35초까지 늘어난다.

### 6.3 ID의 순서와 쪽 나누기

**[사실]** ObjectId는 `초(4바이트) + 프로세스마다 다른 난수(5바이트) + 하나씩 느는 수(3바이트)`다. 한 프로세스에서 같은 초에 만든 ID도 만든 순서대로 커진다.

- 정렬과 커서는 `_id`만 쓴다. `occurred_at`은 기간 필터와 표시에만 쓴다.
- **늦게 저장돼도 빠지지 않는다**: 저장은 대기열의 앞에서부터 하나씩 한다. 아직 저장하지 않은 로그의 ID는 이미 저장된 모든 로그의 ID보다 크다. 그래서 화면이 지나간 자리에 나중에 끼어드는 로그가 없다.
- 같은 초의 로그도 ID가 모두 다르므로 쪽 사이에서 겹치거나 빠지지 않는다.
- 여러 스레드가 거의 동시에 남기면 1/1000초 단위에서 표시 순서와 시각 순서가 다를 수 있다.
- 예외: 서버 시계가 뒤로 가거나, 같은 초 안에 앱이 다시 뜨거나, 3바이트 수가 한 바퀴 돌면 순서가 어긋날 수 있다. 아주 드물고, 겹치지는 않으며, 새로고침하면 모두 보인다.

## 7. 시작과 종료

```python
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    client = await init_db()
    log_store.start(LogRepository().insert)
    try:
        async with mcp_lifespan():
            await start_chat()
            logger.info("coopsense API 시작 ...")
            yield
            await stop_chat()
    finally:
        await log_store.stop()
        await client.close()
    logger.info("coopsense API 종료")
```

| 때 | 동작 |
| -- | ---- |
| `setup_logging` 뒤, DB 연결 전 | 대기열에 쌓인다. 연결 뒤 저장한다 |
| `init_db()` 실패 | 저장 작업을 시작하지 않는다. 파일에만 남는다 |
| DB 연결 뒤의 시작 실패 | `finally`가 그때까지의 로그를 저장하고 DB를 닫는다. 전에는 이때 DB를 닫지 않았다 |
| 종료 | 채팅과 MCP를 끝낸 뒤 `stop()`, 그다음 DB를 닫는다 |
| `stop()` 뒤 | 대기열을 비우고 닫는다. 그 뒤의 로그는 파일에만 남는다 |

`stop()`의 순서:

1. `asyncio.timeout(5)` **안에서** 저장 작업을 취소하고 끝나기를 기다린 뒤 `_drain()`을 한 번 부른다.
2. 시간이 넘거나 저장에 실패하면 기다리지 않고 `_report`로 알린다(1분에 한 번 제한은 그대로다). 예외를 밖으로 내지 않는다.
3. 잠금 안에서 대기열과 버린 수를 비우고 닫는다. 다음 `start()`가 다시 연다.

**MongoDB가 멈춘 채 종료하면 전체 종료에 약 30초가 걸린다.** `stop()`은 5초 안에 끝나지만, 그다음의 `client.close()`가 오래 걸린다(9장 3번). #59 전에도 같았다. Docker는 기본으로 10초만 기다리므로 이때는 컨테이너가 강제 종료된다. `docker-compose.yml`에 대기 시간(`stop_grace_period`)을 따로 정하지 않았다.

**시작 실패의 uvicorn 로그는 DB에 남지 않는다.** **[사실]** Starlette는 lifespan이 끝난 뒤에 실패를 알리고, uvicorn은 그때 원문이 든 문장을 남긴다. 이미 DB를 닫은 뒤다. 이 로그가 대기열에 들어가는 경우에도 2.3에 따라 문장이 바뀐다.

### 핸들러 달기

- `setup_logging`은 이름이 `coopsense-db`인 `LogStoreHandler`(수준은 `LOG_LEVEL`) 하나를 만들어 **root와 `uvicorn`** 로거에 단다. `uvicorn.error`는 `uvicorn`으로 전달되고, `uvicorn`은 root로 전달하지 않는다 **[사실]**. `uvicorn.access`는 INFO뿐이고 외부의 INFO는 저장하지 않으므로 달지 않는다.
- **저장 기준** (#111): 콘솔과 파일처럼 `LOG_LEVEL`을 따른다. 기본값이 `INFO`이므로 INFO도 저장한다.

  | 로거 | DB에 저장하는 수준 |
  | ---- | ------------------ |
  | 우리 코드 (`app.*`) | `LOG_LEVEL` 이상 |
  | 외부 라이브러리 | `LOG_LEVEL`과 WARNING 중 높은 쪽 이상. 문장을 저장하지 않으므로(2.3) INFO를 넣으면 같은 안내 문장만 쌓인다 |

- INFO와 DEBUG에도 2장의 규칙이 그대로 적용된다. 서버 폴더(`log_dir`)와 MQTT 브로커 주소를 찍는 INFO 두 곳을 `FileOnly`로 감쌌다.
- DEBUG 로그: 채팅 처리 시작, 이미 가져간 질문, MQTT 알림 발송, VM 조회 시간, LLM 응답 시간. 시간과 건수만 있고 질문, 답변, 쿼리는 없다.
- **LLM 응답 시간**: `core/timed_llm.py`의 `TimedChatOllama`가 호출마다 `LLM 응답 id=… 용도=… 시간=…초 결과=… 입력토큰=… 출력토큰=…`을 남긴다. 용도는 문서, 이어 묻기, 시세다. 문서 검색 시간은 들어가지 않는다. 시간 초과는 `결과=CancelledError`로 남는다.
- 두 번 부르면 `_replace_handlers`가 이름으로 찾아 바꿔 끼운다. 대기열은 핸들러가 아니라 전역 `log_store`에 있어 내용이 남는다.

### 시험에서의 격리

- `tests/conftest.py`가 앱을 불러오기 전에 `MONGODB_URL`과 `MONGODB_DB`를 로컬 시험 DB로 바꾼다 **[사실]**. 저장 함수는 `init_db()`가 연결한 DB만 쓰므로 실제 DB에 쓰지 않는다.
- `db` 픽스처가 `service_logs`도 비운다.
- 앱을 띄우지 않는 시험의 로그는 저장되지 않는다. 앱이 끝날 때 대기열을 비우고 닫으므로 앞 시험의 로그가 다음 시험에 섞이지 않는다.
- 대기열 시험은 새 `LogStore()`와 가짜 저장 함수를 쓴다.

## 8. 조회 API

`GET /api/v1/admin/logs` (`operationId: adminListLogs`). 계약의 원본은 `docs/openapi-admin.yml`이다.

| 매개변수 | 형식 | 규칙 |
| -------- | ---- | ---- |
| `level` | DEBUG, INFO, WARNING, ERROR, CRITICAL | 하나만. 생략하면 전체 |
| `date_from`, `date_to` | `YYYY-MM-DD` | 한국 날짜. `date_to`도 포함한다. 한쪽만 보내도 된다. 2000-01-01~2099-12-31 |
| `q` | 문자열 | 앞뒤 공백을 뗀 뒤 100자까지. 비면 조건이 없는 것이다 |
| `before` | ObjectId | 이 ID보다 오래된 로그만 |
| `limit` | 1~100 | 기본 50 |

```python
query = {}
if level: query["level"] = level
if date_from: query.setdefault("occurred_at", {})["$gte"] = datetime.combine(date_from, time.min, KST)
if date_to: query.setdefault("occurred_at", {})["$lt"] = datetime.combine(date_to + timedelta(days=1), time.min, KST)
if before: query["_id"] = {"$lt": before}
if q:
    match = {"$regex": re.escape(q), "$options": "i"}
    query["$or"] = [{field: match} for field in SEARCH_FIELDS]
# sort(_id 내림차순), limit + 1건을 읽어 has_more를 정한다
```

- `SEARCH_FIELDS`: `message`, `logger`, `exception.type`, `exception.causes`, `request.path`. 원인의 종류도 찾으므로, 목록에는 검색어가 보이지 않고 상세에만 보이는 로그가 있을 수 있다.
- 날짜는 `stock_prices/dependencies.py`의 `check_date_format`으로 먼저 거른다. pydantic의 `date`는 숫자와 0시가 붙은 값도 받기 때문이다.
- 상한 2099년은 `date_to + 1일`이 넘쳐 500이 되는 것을 막는다.
- `q`에 NUL 글자(`%00`)가 있으면 422다. MongoDB의 정규식이 받지 않는다.
- 목록의 한 항목에 3장의 모든 항목을 넣는다. 상세 API는 없다. `schema_version`은 내보내지 않는다.
- 없는 항목: `exception`과 `request`는 null, 그 안의 목록은 빈 목록이다.

| 상태 | 때 | `detail` |
| ---- | -- | -------- |
| 401 | 로그인하지 않음, 비활성 사용자, API 키만 보냄 | `로그인이 필요합니다.` |
| 403 | 관리자가 아님 | `관리자 권한이 필요합니다.` |
| 422 | 잘못된 값, `date_from`이 `date_to`보다 늦음 | FastAPI의 검증 오류 목록 |
| 503 | 로그를 읽는 중 DB 오류 | `로그를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.` |

- 인증은 라우터의 `Depends(get_admin_user)`다. 401과 403이 422보다 먼저다.
- 503은 `LogRepository`가 `PyMongoError`를 `ServiceUnavailableError`로 바꿔 낸다. 원인은 `logger.warning("로그 조회 실패: %r", exc)`로 남긴다.
- **MongoDB가 완전히 멈추면 503이 아니라 500이다.** 로그인 확인이 먼저 실패하기 때문이며 다른 API와 같다. #59에서 바꾸지 않았다.

**기존 클라이언트를 깨는 변경: 없음.** 새 주소를 더할 뿐이고 기존 응답은 바뀌지 않는다.

## 9. 구현 첫 단계에 확인한 것

| # | 확인한 것 | 기대와 달랐다면 | 결과 (2026-12-30) |
| - | ---- | ------------- | ---- |
| 1 | 실제 uvicorn에서 예외를 내고 핸들러가 `request_info`를 읽는지. 연결을 다시 쓰는 요청(keep-alive)에서 경로가 섞이지 않는지 **[추정]** | 미들웨어에서 예외 객체에 메서드와 경로를 붙이고 그대로 다시 올린다 | **기대와 같다.** h11과 httptools에서 연결 12개를 각각 5번씩 다시 쓴 뒤 예외를 냈다. 12건이 저장됐고 경로가 모두 맞았다. 요청을 한꺼번에 보내도(pipelining) 같다. 예외가 나면 uvicorn이 그 연결을 닫는다 |
| 2 | `uvicorn app.main:app`과 `--reload`로 띄운 뒤 두 로거에 핸들러가 하나씩 있는지 **[추정]** | `setup_logging`을 부르는 때를 다시 정한다 | **기대와 같다.** 두 방법 모두 root와 `uvicorn`에 `coopsense-db`가 하나씩 있다. `uvicorn.error`에는 핸들러가 없고 `uvicorn`으로 전달한다 |
| 3 | MongoDB를 멈춘 채 종료하면 5초 안에 `stop()`이 끝나는지. 드라이버가 취소를 바로 따르는지 **[추정]** | 저장 작업을 기다리지 않고 버린다 | **기대와 같다.** 닫힌 포트와 응답이 멈춘 프록시에서 모두 취소는 0.01초 안에, `stop()`은 5.0초에 끝났다. 다만 그다음의 `client.close()`가 DB에 한 번 연결한 뒤라면 24~30초 걸린다. 로그 저장이 없어도 같으므로 이번에 바꾸지 않았다 |
| 4 | `re.escape`로 바꾼 `.*(`, `[`, `\`, 공백, `#`, 한글이 MongoDB에서 글자 그대로 맞는지 **[추정]** | 정규식의 특수문자만 직접 바꾼다 | **기대와 같다.** 특수문자, 공백, 한글, 이모지 등 27가지가 글자 그대로 맞았다. NUL은 `OperationFailure`라 422로 거르는 것이 맞다 |

uvicorn 시험은 시험 안에서 서버를 띄운다. `uvicorn.Config`의 기본 로그 설정은 달아 둔 핸들러를 떼어 내므로 `log_config=None`을 주고, `uvicorn` 로거의 `propagate`를 시험 동안만 거짓으로 둔다. 그대로 두면 root에도 전달되어 두 건이 된다.

## 10. 시험 목록

괄호는 기획서 8.1의 번호다. 1~18은 `tests/test_log_store.py`, 19~23은 `tests/test_admin_logs.py`에 있다.

**저장**

1. `LOG_LEVEL=WARNING`으로 앱을 띄우고 WARNING, ERROR, INFO를 남기면 앞의 둘만 3장의 모양으로 저장된다. `ServiceLog`로 읽을 수 있다. (1)
2. 실제 uvicorn에서 처리하지 못한 예외를 `?secret=...`과 함께 낸다. 한 건이고 메서드, 경로, 종류, 위치가 있으며 쿼리는 없다. 응답은 500이고 파일에 원문이 있다. (2, 3)
3. 응답을 시작한 뒤의 예외와 `/api/v1/mcp`의 예외도 한 건이다. 200자가 넘는 경로는 줄어든다. (2)
4. `setup_logging`을 두 번 불러도 한 건이다. (4)
5. `occurred_at_ttl` 인덱스의 값이 2,592,000초다. (5)

**원문**

6. 13곳마다 비밀 글자가 든 오류를 일으킨다. DB 문서 전체를 글자로 바꿔도 비밀 글자가 없고, 파일에는 전과 같은 글이 있다. `worker.py` 142는 파일에도 없다. (6)
7. 원인으로 이어진 예외의 문구는 없고 종류는 순서대로 있다. 원인이 돌고 돌아도 끝난다. (7)
8. `%s`, `%r`, dict 인자, 목록 안의 예외, `logger.error(exc)`에서 종류만 남는다. dict를 통째로 찍으면 `<dict>`다. (8)
9. 외부 로거의 WARNING과, 원문이 든 `uvicorn.error`의 시작 실패 문장이 안내 문장으로 저장된다. 앱이 떠 있는 동안 같은 문장을 남겨 확인한다. (9)
10. 저장된 모든 파일 이름에 루트의 전체 경로가 없다. 31개 이상의 위치는 앞 5개, 뒤 25개다. (10)
11. DB 핸들러를 거친 뒤에도 `record`의 `msg`, `args`, `exc_info`가 같은 객체다. (6, 9)

**실패**

12. 저장 함수가 멈춰 있어도 API 응답이 같고 바로 온다. (11)
13. 계속 실패해도 `log_store`와 `pymongo` 로그가 대기열에 없고, 파일에는 1분에 한 번이다. (12)
14. 실패 뒤 다시 되면 원래 시각과 ID로 한 번씩 저장된다. 저장한 뒤 연결 오류가 난 경우(중복)도 본다. (13)
15. 1,001번째부터 버리고, 다시 될 때 버린 수가 한 건으로 남는다. (14)
16. 저장할 수 없는 한 건만 버리고 다음 건을 저장한다. (13)
17. 시작 전과 종료 직전의 로그가 저장된다. 저장이 끝나지 않아도 제한 시간 뒤 종료된다. 종료 뒤의 로그는 대기열에 없다. (15)
18. 여러 스레드에서 동시에 넣어도 수가 맞고 ID가 대기열 순서대로 커진다. (13, 17)

**조회 API**

19. 비로그인 401, 일반 사용자 403, API 키만 보내면 401. (16)
20. 최신순이다. 다음 쪽을 부르기 전에 새 로그를 넣어도 빠지거나 겹치지 않는다. 같은 초의 로그로도 본다. (17)
21. 필터를 각각, 함께 적용한다. 한국 시간 00:00:00.000과 23:59:59.999, `.*`, `(`, `\`를 본다. (18)
22. 잘못된 수준, 날짜 형식, 없는 날짜, 범위 밖 날짜, 뒤집힌 기간, 커서, 101자, NUL은 422다. (19)
23. DB 읽기 오류는 503이고 본문에 원문이 없다.

기획서의 20~23은 화면 시험 `manage/src/pages/logs/LogsPage.test.tsx`에 있다. 24는 전체 시험과 린트다.
