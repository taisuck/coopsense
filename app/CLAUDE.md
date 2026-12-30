# coopsense

FastAPI 기반 백엔드. LLM 연동 API와 openAPI를 제공한다.

## 기술 스택

- Python 3.14, FastAPI, Uvicorn
- MongoDB, Beanie ODM (PyMongo Async)
- pydantic-settings (설정), pytest (테스트)

## 명령어 (프로젝트 루트 C:\workspace\coopsense 에서 실행)

- 가상환경: `.venv\Scripts\activate`
- 서버 실행: `python -m uvicorn app.main:app --reload --port 8000`
  - Windows에서 MQTT 브로커까지 붙여 개발하려면 `--reload`를 붙여 실행해야 한다. uvicorn은 `--reload`가 없으면 Windows에서 ProactorEventLoop를 쓰는데, aiomqtt는 `loop.add_reader`를 쓰므로 이 루프에서는 브로커에 접속하지 못한다 (`app/routers/chat/broker.py` 주석).
  - API는 단일 프로세스(workers 1)를 전제로 한다. 채팅 워커의 대기열·접수 lock이 프로세스 안에 있고, 시작 시 `processing` 질문을 `server_restarted`로 실패 처리하기 때문이다. `--workers`를 늘리지 않는다.
- 테스트: `pytest`
- 린트/포맷: `ruff check .` / `ruff format .`

## 구조

```
app/
├── main.py              # 앱 생성, lifespan, 라우터 등록, 예외 핸들러
├── core/                # config, database, 공통 유틸
└── routers/             # OpenAPI 항목별 폴더
    └── {항목}/          # 예: auth, users, admin_users, chat, stock_prices
        ├── router.py        # (필수) HTTP 입출력만 담당
        ├── schemas.py       # Pydantic 요청/응답
        ├── service.py       # 비즈니스 로직
        ├── repository.py    # DB 접근
        ├── models.py        # DB 모델 (Beanie)
        ├── dependencies.py  # 인증·권한 등 공통 의존성
        └── ...              # 그 밖에 항목에 필요한 파일
```

- OpenAPI 스펙(`docs/openapi*.yml`)의 항목(tag)마다 `routers/` 아래에 폴더를 하나씩 만든다.
- 폴더 이름은 tag 이름을 따르고, `-`는 `_`로 바꾼다. (예: `admin-users` → `admin_users`)
- 예외: `routers/mcp/`는 OpenAPI에 없는 MCP 엔드포인트(`/api/v1/mcp`)다. 계약의 원본은 `docs/mcp.md`이고, MCP SDK(`mcp`, `mcp_types`)와 `httpx2`는 `server.py`와 `client.py`에서만 쓴다.
- 항목과 관련된 코드는 모두 해당 폴더 안에 둔다.
- `router.py`는 반드시 만들고, 나머지 파일은 필요할 때만 만든다.
- 여러 항목이 함께 쓰는 코드는 주로 담당하는 항목의 폴더에 두고 import해서 쓴다. (예: `User` 모델은 `auth/models.py`)
- 특정 항목에 속하지 않는 공통 코드는 `core/`에 둔다.

## 아키텍처 규칙

- 의존 방향: Router → Service → Repository (역방향 import 금지)
- 서비스에서 `HTTPException`을 쓰지 않는다. 도메인 예외를 던지고 `main.py`의 핸들러에서 HTTP 응답으로 변환한다.
- 응답은 항상 Pydantic 스키마(`response_model`)를 쓰고 Beanie 모델(Document)을 직접 반환하지 않는다.
- DB 연결과 모델·인덱스 초기화는 `app/core/database.py`의 `init_db()`에서만 한다. `main.py`의 lifespan이 앱 시작 시 호출한다.
- DB 접근은 Repository에서만 하고, Repository는 `Depends()`로 받는다.
- `async def` 안에서 블로킹 I/O(`requests`, 동기 DB 드라이버 등) 호출 금지.

## 코딩 컨벤션

- 타입 힌트 필수, `Annotated` 의존성 별칭 사용 (예: `UserServiceDep`)
- import는 `from app.xxx import ...` 절대 경로만 사용 (상대 경로 금지)
- 라우터 파일에서 객체를 가져올 때는 `from app.routers.chat.router import router as chat_router`처럼 모듈 안의 객체를 직접 import한다.
- 주석과 docstring은 한국어로 작성한다.

## 환경 설정

- 설정은 `.env`에서 읽는다 (`app/core/config.py`). 필요한 키: `MONGODB_URL`, `MONGODB_DB`, `OLLAMA_URL`, ...
- `OLLAMA_URL`은 `app/core/rag_chain.py`의 `ChatOllama` `base_url`로 쓴다. 기본값은 `http://localhost:11434`이다.
- RAG 벡터 DB는 원격 Chroma 서버를 쓴다. `CHROMA_DB_HOST`, `CHROMA_DB_PORT`, `CHROMA_DB_TENANT`, `CHROMA_DB_DATABASE`, `CHROMA_DB_COLLECTION_NAME`으로 정하고, 앱 시작 때 접속하지 못하면 앱이 뜨지 않는다. 자세한 내용은 @docs/rag.md
- 채팅(`app/routers/chat/`)은 질문을 HTTP로 받아 백그라운드 워커가 처리하고, 결과를 MQTT(공용 Mosquitto, Dynamic Security)로 알린다. 자세한 내용은 @docs/mqtt.md
  - 채팅 처리: `LLM_TIMEOUT_SECONDS`(RAG 처리 제한 시간, 기본 600초), `CHAT_WORKER_CONCURRENCY`(동시 처리 수, 기본 1), `CHAT_QUEUE_LIMIT`(전체 미완료 질문 상한, 넘으면 503)
  - 브로커 접속: `MQTT_HOST`, `MQTT_PORT`(TCP 리스너), `MQTT_TLS`(TLS 접속 여부, 기본 false. 리스너와 맞지 않으면 접속하지 못한다), `MQTT_USERNAME`/`MQTT_PASSWORD`(알림 publish용 서비스 계정), `MQTT_ADMIN_USERNAME`/`MQTT_ADMIN_PASSWORD`(브라우저용 계정을 만들고 지우는 Dynamic Security 관리자 계정)
  - 브라우저 접속: `MQTT_PUBLIC_URL`(브라우저가 접속할 WebSocket 주소, 비우면 웹이 현재 출처로 `wss://<host>/mqtt`를 만든다), `MQTT_TOPIC_PREFIX`(토픽 앞부분, 기본 `coopsense`)
  - 브라우저용 계정 관리: `MQTT_ADMIN_TIMEOUT_SECONDS`(관리 명령 응답 대기, 넘으면 접속 정보 발급 503), `MQTT_CLIENT_TTL_HOURS`(계정 수명), `MQTT_CLIENTS_PER_USER`(사용자당 계정 수 상한)
  - 앱 시작 때 브로커에 접속하지 못해도 앱은 뜬다 (Chroma와 다름). 백그라운드에서 다시 접속하며, 그동안 결과 알림 발송과 접속 정보 발급(`POST /chat/mqtt-credentials`, 503)만 실패한다. 질문 접수·처리·히스토리는 동작한다.
- 시세 조회(`app/routers/stock_prices/`)는 stock-agent가 VictoriaMetrics에 쌓은 시세를 읽는다. 자세한 내용은 @docs/stock-prices.md
  - 접속: `VM_URL`(기본 주소만, 기본값 `http://localhost:8428`. 계정을 넣으면 앱이 뜨지 않는다), `VM_USERNAME`/`VM_PASSWORD`(HTTP Basic 계정, `VM_USERNAME`을 비우면 인증 없이 호출), `VM_TIMEOUT_SECONDS`(요청 하나가 VM을 기다리는 전체 시간, 기본 5초, 넘으면 503)
  - 장 시각: `STOCK_MARKET_OPEN`, `STOCK_MARKET_CLOSE`(KST, 기본 09:00~15:30). stock-agent의 `market.open`/`close`와 같아야 하고, 차이가 500분을 넘으면 앱이 뜨지 않는다.
  - 앱 시작 때 VM에 접속하지 않는다. VM에 접속하지 못하면 시세 API만 503이다.
- 시세 MCP(`app/routers/mcp/`)는 API 키(`stocks:read`)로 접속한다. `MCP_ALLOWED_HOSTS`(접속을 허용할 호스트 이름, 쉼표로 구분)를 비우면 `localhost`와 `127.0.0.1`로만 접속할 수 있다. 자세한 내용은 `docs/mcp.md`
- 채팅의 시세 답변은 채팅 워커가 자기 API의 `/api/v1/mcp`에 내부 인증으로 접속해 만든다. 자세한 내용은 `docs/chat-stock.md`
  - `CHAT_STOCK_ENABLED`: 사용 여부(기본 false). 끄면 모든 질문을 문서 질문으로 처리하고 내부 인증도 꺼진다.
  - `MCP_INTERNAL_URL`: 자기 자신의 MCP 주소(기본 `http://127.0.0.1:8000/api/v1/mcp`). `127.0.0.1`과 `localhost`만 쓸 수 있고, 틀리면 시세 답변만 꺼진다. API 포트를 바꾸면 함께 고친다.
  - `CHAT_STOCK_NUM_CTX`: 시세 질문의 LLM 입력 크기(기본 8192). 더 작으면 앱이 뜨지 않는다.
- 채팅의 이어 묻기는 LLM이 바로 앞의 대화 하나를 보고 질문을 완전하게 바꿔 쓴 뒤 분류와 답변을 한다. 저장된 질문은 바꾸지 않는다. 자세한 내용은 `docs/chat-followup.md`
  - `CHAT_FOLLOWUP_ENABLED`: 사용 여부(기본 false). 끄면 앞 대화를 읽지 않고 질문마다 따로 답한다. 시세 답변이 꺼져 있어도 문서 질문에는 동작한다.
- `.env`는 절대 커밋하지 않는다. 새 키를 추가하면 `.env.example`도 같이 갱신한다.
- 로그는 `app/core/logger.py`가 콘솔과 날짜별 파일 `{LOG_DIR}/coopsense-YYYY-MM-DD.log`(KST)에 남긴다. 로거는 `logging.getLogger(__name__)`으로 만든다.
  - `LOG_LEVEL`은 우리 코드(`app.*`)에만 적용되고, 외부 라이브러리는 INFO 이상만 남는다.
  - 이 로그는 MongoDB의 `service_logs`에도 30일 동안 남고 관리자 화면에 보인다(외부 라이브러리는 WARNING 이상만). 예외 원문, 외부 응답, 사용자 내용, 접속 정보가 DB에 들어가면 안 된다.
  - 원문은 `FileOnly(값)`(`app/core/log_entry.py`)으로 감싸거나 예외 객체를 `%s`, `%r`의 인자로 넘긴다. f-string이나 `str(exc)`로 문장에 넣지 않는다. DB에 그대로 저장된다.

## 주의사항

- 파일을 직접 실행(`python app\main.py`)하면 `No module named 'app'` 오류가 난다. 항상 루트에서 `-m`으로 실행한다.
- 운영 DB 대상으로 마이그레이션 스크립트(`scripts/migrations/`)를 실행하지 않는다.
- 테스트 없이 `main.py`의 라우터 등록 순서를 바꾸지 않는다.

## 참고 문서

- DB 스키마와 인덱스: @docs/database.md
- RAG(원격 Chroma, Ollama) 구성: @docs/rag.md
- 채팅 MQTT 알림과 Mosquitto 운영: @docs/mqtt.md
- 시세 조회(VictoriaMetrics) 설계: @docs/stock-prices.md
- 시세 MCP 설계와 접속 방법: `docs/mcp.md`
- 채팅의 시세 답변 설계: `docs/chat-stock.md`
- 채팅의 이어 묻기 설계: `docs/chat-followup.md`
- 관리자 로그 조회와 로그의 DB 저장 설계: `docs/admin-logs.md`
- 개발계 배포와 API 베이스 이미지: @docs/deploy.md
- API 설계 규칙(비동기 접수, 커서 페이징, 오류 코드): @docs/api.md
- 기획서와 화면 명세: `docs/prd/`, `docs/ui/` (예: `49-mqtt-async-chat.md`)
- openapi 스펙: @docs/openapi.yml, @docs/openapi-admin.yml
