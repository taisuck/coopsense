# 채팅 MQTT 알림과 Mosquitto 운영 (#49)

채팅 결과는 공용 인프라 Mosquitto 2.x로 브라우저에 알린다. 이 문서는 브로커를 처음 구성하는 사람과 장애를 확인하는 사람을 위한 운영 문서다.

- **기준 데이터는 MongoDB(`chat_messages`)다.** MQTT는 빠른 알림일 뿐이며, 알림을 놓쳐도 히스토리(`GET /chat/messages`)로 복구된다.
- 브로커가 내려가도 앱은 뜨고, 질문 접수·처리·히스토리는 동작한다. 실시간 알림과 접속 정보 발급만 실패한다.
- 계정·권한은 Dynamic Security 플러그인으로 관리한다. 기본 ACL은 거부, 익명 접속은 금지다.

> **확인 필요**: 이 문서의 Mosquitto 설정 파일과 `mosquitto_ctrl` 명령은 코드(`app/routers/chat/`)와 `docs/openapi.yml`의 ACL 표에 맞춰 쓴 것이다. 실제 공용 브로커에서 그대로 실행해 검증하지 않았다. 처음 구성할 때 결과를 확인하고 이 문서를 고친다.

## 1. 채팅 흐름

```
브라우저                         API (단일 프로세스)                      MongoDB         Mosquitto
  |-- POST /chat/mqtt-credentials -->|-- createRole/createClient (관리자 계정) ---------------->|
  |<-- username, password, topic ----|-- mqtt_clients 기록 ------------->|                    |
  |-- wss://<host>/mqtt 접속, topic 구독 ------------------------------------------------------>|
  |-- POST /chat/messages ---------->|-- chat_messages 저장(queued) ---->|                    |
  |<-- 202 (status=queued) ----------|-- 알림 publish (서비스 계정) ------------------------->|
  |                                  |   [워커] queued → processing 저장, 알림                 |
  |                                  |   [워커] RAG (최대 LLM_TIMEOUT_SECONDS)                 |
  |                                  |   [워커] completed/failed 저장 ---->|                    |
  |                                  |-- 알림 publish ------------------------------------------>|
  |<------------------------------------------------------------------- ChatMessageEvent -------|
```

1. **HTTP 접수** (`ChatService.create`): 질문을 `chat_messages`에 `queued`로 저장하고 202를 돌려준다. 사용자당 미완료 1건(409), 전체 미완료 `CHAT_QUEUE_LIMIT`건(503)을 넘으면 거절한다.
2. **워커** (`app/routers/chat/worker.py`): 프로세스 안의 asyncio 큐에서 질문 ID를 꺼내 `CHAT_WORKER_CONCURRENCY`개씩 처리한다. 상태를 원자적으로 `queued` → `processing`으로 바꾼 뒤 RAG를 부른다 ([rag.md](rag.md)). `CHAT_STOCK_ENABLED=true`면 시세 질문은 RAG 대신 시세 도구로 답한다 ([chat-stock.md](chat-stock.md)). `CHAT_FOLLOWUP_ENABLED=true`면 그 전에 바로 앞의 대화를 보고 질문을 바꿔 쓴다 ([chat-followup.md](chat-followup.md)). 알림의 `question`은 사용자가 쓴 그대로다. 제한 시간과 알림은 같다.
3. **DB 저장**: 상태가 바뀔 때마다 DB에 먼저 저장한다 (`processing`, `completed`, `failed`).
4. **MQTT 알림**: 저장한 메시지 전체를 그 사용자 토픽으로 publish 한다. 접수(`queued`) 때도 한 번 보낸다.

| 항목 | 값 |
| ---- | -- |
| 토픽 | `{MQTT_TOPIC_PREFIX}/users/{userId}/chat` (기본 `coopsense/users/{userId}/chat`, `{userId}`는 `users._id` hex) |
| 페이로드 | `ChatMessageEvent` JSON: `{"type": "chat.message.updated", "message": {...}}` (`docs/openapi.yml`) |
| QoS / retain / 세션 | QoS 1, retain 없음, clean session |

- 앱 시작 때 `processing`으로 남은 질문은 `failed(server_restarted)`로 바꾸고, `queued`는 접수 순서대로 다시 처리한다.
- **API는 단일 프로세스(workers 1)를 전제로 한다.** 대기열과 접수 lock이 프로세스 안에 있다. 프로세스를 늘리면 시작 시 복구가 다른 프로세스의 작업을 끊는다.

## 2. Mosquitto 구성 (공용 인프라)

MongoDB, Ollama, Chroma처럼 coopsense의 `docker-compose.yml` 밖에서 따로 띄운다. #33(N8n 알림)도 같은 브로커를 쓸 예정이다.

### 2.1 리스너

| 리스너 | 포트(예) | 누가 쓰나 | 노출 범위 |
| ------ | -------- | --------- | --------- |
| MQTT TCP | 1883 | API 서비스 계정·API 관리자 계정 (`MQTT_HOST`, `MQTT_PORT`), 운영자의 `mosquitto_ctrl` | 내부망만 (같은 서버 또는 사내망·Tailscale) |
| MQTT TCP + TLS | 8883 | 1883 대신 쓸 수 있다 (`MQTT_TLS=true`) | 내부망 권장 |
| WebSocket (`protocol websockets`) | 9001 | 브라우저 (web nginx `/mqtt` 경유) | 내부망만. 앞단 TLS 종료 지점·web nginx에서만 접근 |

- 1883과 9001은 평문이다. 외부에 직접 열지 않는다.
- 8883처럼 TLS 리스너(`certfile`, `keyfile`)를 쓰면 `MQTT_TLS=true`로 한다. API는 시스템 CA로 인증서를 검증하므로 공인 인증서(Let's Encrypt 등)가 필요하고, `MQTT_HOST`는 인증서의 도메인과 같아야 한다. 인증서가 만료되면 API도 접속하지 못한다.
- 개발 서버(`npm run dev`)는 `/mqtt`를 `DEV_MQTT_PROXY_TARGET`(기본 `ws://localhost:9001`)으로 넘긴다.

설정 파일 예 (`mosquitto.conf`, **확인 필요**: Mosquitto 세부 버전에 따라 플러그인 경로와 지시어가 다를 수 있다)

```conf
per_listener_settings false
allow_anonymous false

# API와 운영자용 (내부망)
listener 1883
protocol mqtt

# 브라우저용 WebSocket (앞단 프록시에서만 접근)
listener 9001
protocol websockets

# Dynamic Security
plugin /usr/lib/mosquitto_dynamic_security.so
plugin_opt_config_file /mosquitto/config/dynamic-security.json

persistence true
persistence_location /mosquitto/data/
log_dest stdout
```

- `dynamic-security.json`과 `persistence_location`은 영속 볼륨에 둔다 (6장 백업).
- WebSocket 리스너는 요청 경로를 가리지 않는다고 보고 `/mqtt` 경로를 그대로 넘긴다 (`web/.env.example` 주석). **확인 필요**: 실제 브로커에서 `/mqtt` 경로로 접속되는지 확인한다.

### 2.2 브라우저 경로: `wss://<host>/mqtt`

서비스는 HTTPS로 노출한다. 브라우저는 같은 출처의 `wss://<host>/mqtt`로만 접속한다 (`ws://`는 개발 `localhost` 전용).

```
브라우저 ──wss://<host>/mqtt──▶ [앞단 TLS 종료] ──ws──▶ [web nginx: location = /mqtt] ──ws──▶ [Mosquitto :9001]
```

- 웹은 접속 정보 응답의 `url`(= `MQTT_PUBLIC_URL`)을 쓰고, 비어 있으면 현재 페이지 출처로 만든다 (`https:` → `wss://<host>/mqtt`).
- TLS 종료 지점부터 Mosquitto까지 **모든 프록시**가 `/mqtt`에 대해 다음을 지켜야 한다.
  - HTTP/1.1, `Upgrade: websocket`, `Connection: upgrade` 헤더 전달
  - `Sec-WebSocket-Protocol`(서브프로토콜 `mqtt`)을 지우지 않음
  - 읽기 타임아웃을 MQTT keepalive(웹 30초)보다 넉넉하게 (web nginx는 1시간)
- web nginx(`web/conf/nginx.conf.template`)는 위 설정이 되어 있다. **배포 때 `set $mqtt_upstream ...;` 한 줄을 실제 브로커 WebSocket 리스너 주소로 바꿔야 한다** (지금 값은 자리 표시). 자세한 내용은 `web/CLAUDE.md`의 Docker 절.
- **확인 필요**: 운영의 앞단 TLS 종료 지점(별도 리버스 프록시 유무)과 그 프록시의 `/mqtt` 업그레이드 설정.

## 3. Dynamic Security 초기 설정

최초 1회 운영자가 한다. 아래 이름은 예시이며, 비밀번호는 `<...>` 자리에 직접 정해 넣고 문서·저장소에 남기지 않는다.

| 계정 | 예시 이름 | 용도 | 앱 설정 키 |
| ---- | --------- | ---- | ---------- |
| 사람용 관리자 | `<broker-admin>` | 운영자가 `mosquitto_ctrl`로 브로커 관리 | (앱은 쓰지 않음) |
| API 관리자 | `<coopsense-api-admin>` | API가 브라우저용 계정·역할을 만들고 지움 | `MQTT_ADMIN_USERNAME`, `MQTT_ADMIN_PASSWORD` |
| API 서비스 | `<coopsense-api-publisher>` | API가 결과 알림을 publish | `MQTT_USERNAME`, `MQTT_PASSWORD` |
| 브라우저용 | `coopsense-user-{userId}-{난수}` | API가 발급마다 자동 생성 | (자동) |

- 세 계정을 분리한다. 서비스 계정 비밀번호가 새어도 계정·권한을 바꿀 수 없고, API 관리자 계정은 사람용 관리자와 따로 바꾸거나 막을 수 있다.

### 3.1 플러그인 초기화와 사람용 관리자

```sh
# 컨테이너 안에서 실행. 비밀번호를 묻는다.
mosquitto_ctrl dynsec init /mosquitto/config/dynamic-security.json <broker-admin>
```

이후 명령은 모두 사람용 관리자로 1883 리스너에 접속해 보낸다. 아래에서 `CTRL`은 다음을 줄여 쓴 것이다.

```sh
mosquitto_ctrl -h <broker-host> -p 1883 -u <broker-admin> -P '<broker-admin-password>' dynsec ...
```

### 3.2 기본 ACL과 익명 접속

```sh
CTRL setDefaultACLAccess publishClientSend deny
CTRL setDefaultACLAccess subscribe deny
CTRL setDefaultACLAccess publishClientReceive allow   # 구독한 토픽만 받으므로 허용
CTRL setDefaultACLAccess unsubscribe allow
CTRL getDefaultACLAccess                              # 결과 확인
```

- 익명 접속은 `mosquitto.conf`의 `allow_anonymous false`로 막고, Dynamic Security의 익명 그룹은 만들지 않는다.

### 3.3 API 관리자 계정

API(`DynSecAdmin`)는 `$CONTROL/dynamic-security/v1`에 명령을 보내고 `$CONTROL/dynamic-security/v1/response`를 구독해 응답을 받는다.

```sh
CTRL createRole coopsense-api-admin
CTRL addRoleACL coopsense-api-admin publishClientSend '$CONTROL/dynamic-security/#' allow
CTRL addRoleACL coopsense-api-admin subscribeLiteral '$CONTROL/dynamic-security/v1/response' allow
CTRL addRoleACL coopsense-api-admin publishClientReceive '$CONTROL/dynamic-security/v1/response' allow
CTRL createClient <coopsense-api-admin>            # 비밀번호를 묻는다
CTRL addClientRole <coopsense-api-admin> coopsense-api-admin
```

### 3.4 API 서비스 계정 (publish 전용)

```sh
CTRL createRole coopsense-api-publisher
CTRL addRoleACL coopsense-api-publisher publishClientSend 'coopsense/users/+/chat' allow
CTRL createClient <coopsense-api-publisher>        # 비밀번호를 묻는다
CTRL addClientRole <coopsense-api-publisher> coopsense-api-publisher
```

- 토픽의 `coopsense`는 `MQTT_TOPIC_PREFIX` 값이다. 바꾸면 이 ACL도 맞춘다 (4.3).
- `$CONTROL`에는 아무 권한도 주지 않는다.

### 3.5 앱 설정

`app/.env`(개발계 서버는 `/opt/coopsense/config/app.env`)에 적는다. 값은 문서에 남기지 않는다.

| 키 | 값 |
| -- | -- |
| `MQTT_HOST`, `MQTT_PORT` | 브로커의 TCP 리스너 (기본 `localhost`, `1883`). WebSocket 포트가 아니다 |
| `MQTT_TLS` | TLS 리스너면 `true` (기본 `false`) |
| `MQTT_USERNAME`, `MQTT_PASSWORD` | 3.4의 서비스 계정 |
| `MQTT_ADMIN_USERNAME`, `MQTT_ADMIN_PASSWORD` | 3.3의 API 관리자 계정 |
| `MQTT_PUBLIC_URL` | 보통 비워 둔다 (웹이 현재 출처로 `wss://<host>/mqtt`를 만든다) |
| `MQTT_TOPIC_PREFIX` | 기본 `coopsense` |
| `MQTT_ADMIN_TIMEOUT_SECONDS` | 관리 명령 응답 대기 (기본 5초. 넘으면 접속 정보 발급 503) |
| `MQTT_CLIENT_TTL_HOURS`, `MQTT_CLIENTS_PER_USER` | 브라우저용 계정 수명(기본 24시간)과 사용자당 상한(기본 10) |

## 4. 브라우저용 계정

### 4.1 발급 (`POST /chat/mqtt-credentials`)

API 관리자 계정으로 관리 명령 두 개를 한 번에 보낸다 (`MqttCredentialService.issue`).

1. `createRole coopsense-user-{userId}`: ACL `subscribeLiteral {prefix}/users/{userId}/chat` 허용 하나. 이미 있으면 그대로 쓴다.
2. `createClient`: username과 client ID는 `coopsense-user-{userId}-{난수 16 hex}`, 비밀번호는 난수, 역할은 1의 역할. client ID를 계정에 묶으므로 다른 client ID로는 접속할 수 없다.

- **발급 요청(탭)마다 새 계정을 만든다.** 한 탭이 새로 받아도 다른 탭의 계정·연결은 바뀌지 않는다.
- 비밀번호는 응답에서만 준다. DB·로그에 남기지 않고, 응답은 `Cache-Control: no-store`다.
- 발급 기록(username, 만료 시각)은 `mqtt_clients`에 남긴다 ([database.md](database.md)).
- 웹은 받은 접속 정보를 탭 메모리에 두고 다시 쓴다. 브로커가 인증을 거부할 때만 새로 받는다.

### 4.2 수명과 정리

| 규칙 | 동작 |
| ---- | ---- |
| 수명 | 발급 후 `MQTT_CLIENT_TTL_HOURS`(기본 24시간)가 지나면 정리 대상 |
| 정리 주기 | API 안의 작업이 10분(`CLEANUP_INTERVAL_SECONDS = 600`)마다 만료 계정을 50개씩 `deleteClient`로 지우고 기록도 지운다 |
| 사용자당 상한 | `MQTT_CLIENTS_PER_USER`(기본 10)를 넘으면 발급 직후 가장 오래된 계정부터 지운다 |
| 회원 비활성화 | 그 사용자의 계정을 모두 지운다 (역할은 남김) |
| 회원 삭제 | 계정과 역할 `coopsense-user-{userId}`를 함께 지운다 |

- 브로커에서 지웠거나 "없다"는 응답을 받은 계정만 기록을 지운다. 브로커 장애로 못 지운 계정은 기록이 남아 다음 정리 주기에 다시 지운다.
- 회원 삭제 때 역할 삭제가 실패하면 다시 시도하지 않는다. 남은 역할은 4.4처럼 직접 지운다.
- 지운 계정으로 접속 중이던 탭은 끊기고, 웹이 접속 정보를 새로 받아 다시 접속한다. **확인 필요**: `deleteClient`가 접속 중인 연결을 바로 끊는지 실제 브로커에서 확인한다.
- 같은 사용자가 탭을 상한보다 많이 열면, 새 탭의 발급이 가장 오래된 탭의 계정을 지운다. 그 탭은 다시 발급받으므로 탭끼리 번갈아 끊길 수 있다.

### 4.3 `MQTT_TOPIC_PREFIX`를 바꿀 때

- 서비스 계정 역할의 publish ACL(3.4)을 새 prefix로 바꾼다.
- 이미 있는 사용자 역할 `coopsense-user-{userId}`는 API가 다시 만들지 않으므로(이미 있으면 그대로 씀) 예전 토픽 ACL이 남는다. 바꾸기 전에 사용자 역할을 지우거나 ACL을 고쳐야 한다.

### 4.4 계정·역할 직접 확인

```sh
CTRL listClients            # coopsense-user-* 수가 사용자 수 × 탭 수 정도인지
CTRL getClient <username>
CTRL listRoles
CTRL deleteClient <username>
CTRL deleteRole coopsense-user-<userId>
```

## 5. 비밀번호 교체 (서비스 계정·API 관리자 계정)

1. `CTRL setClientPassword <account>`로 새 비밀번호를 정한다.
2. 앱 설정 파일의 `MQTT_PASSWORD` 또는 `MQTT_ADMIN_PASSWORD`를 바꾸고 API를 다시 시작한다.

- 1과 2 사이에는 알림 발송(서비스 계정)이나 접속 정보 발급(관리자 계정)이 실패한다. 질문 처리는 계속된다.
- 브라우저용 계정은 교체 대상이 아니다 (수명 만료로 자동 교체).

## 6. `dynamic-security.json` 백업

- 계정·역할·ACL과 비밀번호 해시가 들어 있다. **비밀 자료로 다룬다.**
- 영속 볼륨에 두고 정기적으로 복사해 둔다. 복원은 브로커를 멈추고 파일을 바꾼 뒤 다시 띄운다.
- 잃으면 3장의 관리자·서비스 계정과 역할을 다시 만들어야 한다. 그동안 실시간 알림이 멈춘다. 브라우저용 계정은 다시 만들 필요가 없다 (웹이 인증 실패 후 새로 발급받는다).
- 예전 백업으로 복원하면
  - 백업 뒤에 만든 브라우저용 계정은 브로커에 없다. 웹은 인증 실패 후 새로 발급받고, 남은 `mqtt_clients` 기록은 정리 작업이 "없음" 응답을 받아 지운다.
  - 백업 뒤에 지운 계정·역할은 되살아나는데 `mqtt_clients`에 기록이 없어 자동으로 지워지지 않는다. 4.4로 찾아 직접 지운다.

## 7. 장애 시 동작

| 상황 | API | 브라우저 |
| ---- | --- | -------- |
| 앱 시작 때 브로커에 접속 못 함 | 앱은 뜬다. 2초부터 두 배씩 최대 60초 간격으로 다시 접속 | 접속 정보 발급 503 → 실시간 끔 배지 |
| 브로커 연결이 끊긴 동안의 알림 | 버린다 (다시 보내지 않음). 원본은 DB | 미완료 질문이 있으면 30초마다 히스토리 재조회 |
| 연결은 정상인데 알림이 전달되지 않음 (서비스 계정에 publish 권한이 없음 등) | 브로커가 오류 없이 버려 로그가 남지 않는다. 3.4의 역할과 ACL을 확인 | 배지 없음. 미완료 질문이 있으면 30초마다 히스토리 재조회 |
| 발송 대기열(1,000건)이 가득 참 | 넘친 알림을 버리고 로그 | 위와 같음 |
| 관리 명령 실패·시간 초과(`MQTT_ADMIN_TIMEOUT_SECONDS`) | 접속 정보 발급 503. 만료 정리는 다음 주기에 다시 | 재시도 (2, 4, 8, 16, 30초). 연속 5회 실패나 503이면 "끔" 배지, 이후 30초마다 재시도 |
| 브라우저 계정이 거부됨 (만료·삭제) | - | 접속 정보를 새로 받는다. 새로 받은 것도 거부되면 다시 받기를 1, 2, 4, 8, 15분 미룬다 |
| web nginx가 브로커를 못 찾음 | - | `/mqtt` 502. 히스토리 재조회로 동작 |
| 회원 삭제·비활성화 중 브로커 장애 | 회원 처리는 계속. 브로커 계정 기록은 남겨 정리 작업이 나중에 지운다 | - |

- 웹은 미완료 질문이 있는 동안 연결 상태와 관계없이 30초마다 히스토리 최신 페이지를 다시 불러온다. 답변이 매번 최대 30초 늦게 보이면 실시간 알림이 오지 않는 것이다.
- 웹은 MQTT에 (다시) 접속할 때마다, 그리고 화면이 다시 보일 때 히스토리 최신 페이지를 다시 불러온다. 그래서 끊긴 사이 완료된 답변도 보인다.
- MQTT 접속은 채팅 화면에 있을 때만 유지한다.

### 확인할 로그 (`app/core/logger.py`, `logs/coopsense-YYYY-MM-DD.log`)

| 로그 문구 | 뜻 |
| --------- | -- |
| `MQTT 브로커 접속 <host>:<port>` | 서비스 계정 연결 성공 |
| `MQTT 브로커 연결 실패 또는 끊김 (N초 뒤 재시도)` | 연결 실패. 주소·계정·브로커 상태 확인 |
| `MQTT 브로커에 연결되지 않아 알림을 버림` / `MQTT 발송 대기열이 가득 차 알림을 버림` | 알림 유실 (답변은 DB에 있음) |
| `MQTT 관리 명령 실패` / `MQTT 계정 생성 실패` | 관리자 계정 권한·비밀번호·응답 시간 확인 |
| `만료된 MQTT 계정 N개를 지움` / `만료된 MQTT 계정 정리 실패` | 정리 작업 결과 |
| `질문 거절(503, 대기열 가득 참)` | `CHAT_QUEUE_LIMIT` 도달 |

- `Connection reset by peer`와 `Operation timed out`이 함께 반복되면 포트와 `MQTT_TLS`가 맞는지 본다. TLS 리스너에 평문으로 접속하거나 `MQTT_PORT`에 WebSocket 포트를 적으면 이렇게 된다.
- Windows에서 `--reload` 없이 API를 띄우면 aiomqtt가 ProactorEventLoop에서 접속하지 못해 연결 실패 로그가 반복된다. `app/CLAUDE.md`의 명령어 절대로 `--reload`로 띄운다.

## 8. 점검 방법

모든 값은 자리 표시다. 실제 주소·비밀번호를 문서나 셸 기록에 남기지 않는다.

**API 쪽 접속**: API 로그에 `MQTT 브로커 접속`이 찍히는지 본다.

**알림 수신 확인** (사람용 관리자로 사용자 토픽 엿보기. **확인 필요**: `dynsec init`이 만든 관리자 역할에 `#` 구독 권한이 있는지)

```sh
mosquitto_sub -h <broker-host> -p 1883 -u <broker-admin> -P '<password>' -t 'coopsense/users/+/chat' -v
```

이 상태에서 웹에서 질문을 보내면 `queued` → `processing` → `completed`/`failed` 알림 3건이 보여야 한다.

**권한 확인** (브라우저용 계정: 웹 개발자 도구에서 `mqtt-credentials` 응답 값을 쓰거나 `CTRL createClient`로 시험 계정을 만들어 역할 `coopsense-user-<userId>`를 붙인다. 시험 계정은 끝나면 지운다)

```sh
# 자기 토픽: 구독 성공
mosquitto_sub -h <broker-host> -p 1883 -u <user-account> -P '<password>' -i <user-account> -t 'coopsense/users/<userId>/chat' -v
# 다른 사용자 토픽, 와일드카드, $CONTROL: 구독 거부 (SUBACK 실패 코드)
mosquitto_sub -h <broker-host> -p 1883 -u <user-account> -P '<password>' -i <user-account> -t 'coopsense/users/+/chat' -v
# 익명 접속: 거부
mosquitto_sub -h <broker-host> -p 1883 -t 'coopsense/#'
```

- `-i`(client ID)는 username과 같아야 한다. 다르면 접속이 거부된다.

**WebSocket 경로 확인** (101 Switching Protocols와 `Sec-WebSocket-Protocol: mqtt`가 와야 한다)

```sh
curl -i -N --http1.1 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: <base64-16-bytes>" \
  -H "Sec-WebSocket-Protocol: mqtt" \
  https://<service-host>/mqtt
```

**외부 노출 확인**: 외부망에서 브로커의 1883, 9001 포트로 직접 접속되지 않아야 한다.

## 관련 문서

- API 계약과 ACL 표: `docs/openapi.yml` (`info.description`의 MQTT 절, tag `chat`)
- 컬렉션: [database.md](database.md) (`chat_messages`, `mqtt_clients`)
- RAG와 타임아웃: [rag.md](rag.md)
- API 규칙: [api.md](api.md)
- 기획서와 화면 명세: [prd/49-mqtt-async-chat.md](prd/49-mqtt-async-chat.md), [ui/49-mqtt-async-chat.md](ui/49-mqtt-async-chat.md)
