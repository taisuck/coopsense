# Database (MongoDB)

> 원본은 코드(`app/routers/auth/models.py`)이며, 이 문서는 설계 의도와 규칙을 설명한다.
> 모델을 바꾸면 이 문서도 같은 PR에서 갱신한다.

## 개요

- DB: MongoDB, 데이터베이스명 `coopsense` (환경 변수 `MONGODB_DB`)
- 접근: Beanie ODM (PyMongo Async 기반), 모델은 `app/routers/auth/models.py`
- 초기화: `app/core/database.py`의 `init_db()`가 앱 시작 시 호출되며 인덱스도 이때 생성된다.
- 시간은 모두 UTC `datetime`으로 저장한다.

## 컬렉션 관계

```
users 1 ──── N identities        (user_id 참조)
users 1 ──── N refresh_tokens    (user_id 참조)
users 1 ──── N api_keys          (user_id 참조)
users 1 ──── N chat_messages     (user_id 참조)
users 1 ──── N mqtt_clients      (user_id 참조)
```

- 한 사용자가 여러 소셜 계정(구글, 카카오 등)을 연결할 수 있으므로 `identities`를 분리한다.
- 모든 연결은 reference 방식이다. 컬렉션 간 embed는 사용하지 않는다.
- `service_logs`는 다른 컬렉션을 참조하지 않는다.

## users

서비스의 사용자. 프로필과 권한을 가진다.

| 필드              | 타입                       | 필수 | 설명                                      |
| ----------------- | -------------------------- | ---- | ----------------------------------------- |
| `_id`             | ObjectId                   | O    | 기본 키                                   |
| `email`           | string \| null             |      | 소셜 계정에서 받은 이메일. 없을 수 있음   |
| `email_verified`  | bool                       | O    | provider가 검증한 이메일인지 (기본 false) |
| `name`            | string \| null             |      | 표시 이름                                 |
| `picture`         | string \| null             |      | 프로필 이미지 URL                         |
| `role`            | `"user"` \| `"admin"`      | O    | 권한 (기본 `user`)                        |
| `status`          | `"active"` \| `"disabled"` | O    | 계정 상태 (기본 `active`)                 |
| `disabled_reason` | string \| null             |      | 비활성화 사유 (활성 상태이면 null)        |
| `schema_version`  | int                        | O    | 스키마 버전 (현재 1)                      |
| `created_at`      | datetime                   | O    | 생성 시각                                 |
| `updated_at`      | datetime                   | O    | 수정 시각                                 |
| `last_login_at`   | datetime \| null           |      | 마지막 로그인 시각                        |

**인덱스**

| 키      | 옵션                                        | 이유                                      |
| ------- | ------------------------------------------- | ----------------------------------------- |
| `email` | unique, partial (`email`이 string인 문서만) | 이메일 중복 방지. 이메일 없는 계정은 허용 |

## identities

사용자와 소셜 계정의 연결.

| 필드               | 타입                                              | 필수 | 설명                                     |
| ------------------ | ------------------------------------------------- | ---- | ---------------------------------------- |
| `_id`              | ObjectId                                          | O    | 기본 키                                  |
| `user_id`          | ObjectId                                          | O    | `users._id` 참조                         |
| `provider`         | `"google"` \| `"kakao"` \| `"naver"` \| `"apple"` | O    | 로그인 제공자                            |
| `provider_user_id` | string                                            | O    | provider가 부여한 고유 ID (구글은 `sub`) |
| `email`            | string \| null                                    |      | provider가 알려준 이메일 (참고용)        |
| `created_at`       | datetime                                          | O    | 연결 시각                                |
| `last_login_at`    | datetime \| null                                  |      | 이 계정으로 마지막 로그인한 시각         |

**인덱스**

| 키                             | 옵션   | 이유                                                         |
| ------------------------------ | ------ | ------------------------------------------------------------ |
| `(provider, provider_user_id)` | unique | 같은 소셜 계정이 두 번 등록되지 않도록 함. 로그인 시 조회 키 |
| `user_id`                      |        | 사용자의 연동 목록 조회                                      |

**규칙**

- 사용자 식별 기준은 이메일이 아니라 `(provider, provider_user_id)`다.
- 기존 사용자에 자동 연결(병합)은 `email_verified`가 true일 때만 한다.
- provider의 access token은 저장하지 않는다. 필요해지면 암호화해서 별도 필드로 추가한다.

## refresh_tokens

로그인 유지용 refresh token.

| 필드         | 타입           | 필수 | 설명                                            |
| ------------ | -------------- | ---- | ----------------------------------------------- |
| `_id`        | ObjectId       | O    | 기본 키                                         |
| `user_id`    | ObjectId       | O    | `users._id` 참조                                |
| `token_hash` | string         | O    | 토큰 원문의 SHA-256 해시 (**원문은 저장 금지**) |
| `expires_at` | datetime       | O    | 만료 시각                                       |
| `revoked`    | bool           | O    | 폐기 여부 (기본 false)                          |
| `user_agent` | string \| null |      | 발급 시 클라이언트 정보                         |
| `created_at` | datetime       | O    | 발급 시각                                       |

**인덱스**

| 키           | 옵션                         | 이유                              |
| ------------ | ---------------------------- | --------------------------------- |
| `token_hash` | unique                       | 갱신 요청 시 조회                 |
| `expires_at` | TTL (`expireAfterSeconds=0`) | 만료된 문서를 MongoDB가 자동 삭제 |
| `user_id`    |                              | 사용자별 토큰 폐기와 집계         |

**규칙**

- 갱신 시 기존 토큰을 폐기하고 새로 발급한다 (rotation).
- 폐기된 토큰이 다시 사용되면 탈취로 간주하고 해당 사용자의 토큰을 모두 폐기한다.

## stocks

한국투자증권의 주식 종목

| 필드   | 타입           | 필수 | 설명      |
| ------ | -------------- | ---- | --------- |
| `_id`  | ObjectId       | O    | 기본 키   |
| `name` | string \| null |      | 표시 이름 |
| `code` | string \| null |      | 주식 코드 |

**인덱스**

| 키     | 옵션   | 이유                                      |
| ------ | ------ | ----------------------------------------- |
| `code` | unique | 같은 주식 코드가 두 번 등록되지 않도록 함 |

## watchlist_stocks

사용자별 관심 주식종목

| 필드         | 타입           | 필수 | 설명             |
| ------------ | -------------- | ---- | ---------------- |
| `_id`        | ObjectId       | O    | 기본 키          |
| `user_id`    | ObjectId       | O    | `users._id` 참조 |
| `name`       | string \| null |      | 표시 이름        |
| `code`       | string \| null |      | 주식 코드        |
| `created_at` | datetime       | O    | 발급 시각        |

**인덱스**

| 키                | 옵션   | 이유                                                  |
| ----------------- | ------ | ----------------------------------------------------- |
| `(user_id, code)` | unique | 한 사용자가 같은 주식 코드를 두 번 등록하지 않도록 함 |

## api_keys

외부 프로그램(stock-agent 등)이 `X-API-Key` 헤더로 쓰는 API 키. 모델은 `app/routers/api_keys/models.py`.

| 필드                    | 타입                        | 필수 | 설명                                                  |
| ----------------------- | --------------------------- | ---- | ----------------------------------------------------- |
| `_id`                   | ObjectId                    | O    | 기본 키                                               |
| `user_id`               | ObjectId                    | O    | `users._id` 참조 (키 주인)                            |
| `name`                  | string                      | O    | 사용자가 붙이는 이름 (1~50자)                         |
| `prefix`                | string                      | O    | 원문 키의 앞 12자리 (예 `cs_live_a1b2`). 목록 표시용  |
| `key_hash`              | string                      | O    | 원문 키의 SHA-256 해시 (**원문은 저장 금지**)         |
| `scopes`                | string[]                    | O    | 허용 기능 (`stocks:read`, `watchlist:read` 등)        |
| `status`                | `"active"` \| `"revoked"`   | O    | 상태 (기본 `active`)                                  |
| `rate_limit.per_minute` | int                         | O    | 분당 호출 제한 (기본 60). 사용자는 바꿀 수 없음       |
| `expires_at`            | datetime \| null            |      | 만료 시각. null이면 만료 없음                         |
| `last_used_at`          | datetime \| null            |      | 마지막 사용 시각 (5분에 한 번만 갱신)                 |
| `last_used_ip`          | string \| null              |      | 마지막 사용 IP                                        |
| `created_at`            | datetime                    | O    | 발급 시각                                             |
| `revoked_at`            | datetime \| null            |      | 폐기 시각                                             |

**인덱스**

| 키                  | 옵션   | 이유                                                   |
| ------------------- | ------ | ------------------------------------------------------ |
| `key_hash`          | unique | 요청마다 키를 찾는 용도                                |
| `(user_id, status)` |        | 내 키 목록, 활성 키 개수 확인, 관리자 조회             |
| `expires_at`        |        | 만료 키 정리. 이력을 남기기 위해 TTL은 쓰지 않는다     |

**규칙**

- 원문 키는 `cs_live_` + 32바이트 난수이며 발급 응답에서 한 번만 보여 준다.
- 폐기는 삭제가 아니라 `status`를 `revoked`로 바꾼다. 회원을 삭제하면 키 문서도 함께 지운다.
- 키 주인이 비활성화(`disabled`)되면 키도 쓸 수 없다.
- 한 사용자의 활성 키는 최대 20개다.
- `stocks:read`만 있는 키도 MCP로 키 주인의 관심 종목 목록과 시세를 볼 수 있다 (#91). `watchlist:read`는 `GET /watchlist/stocks`에만 필요하다.
- `rate_limit.per_minute`는 MCP 도구 호출에만 적용한다 (#91). 횟수는 DB가 아니라 API 메모리에서 센다. 자세한 내용은 `docs/mcp.md` 7장.

## chat_messages

사용자별 단일 대화의 질문·답변 기록 (#49). 질문 1개와 그 답변 1개가 문서 하나(한 턴)다.
사용자 문서에 배열로 embed하지 않는다 (무한히 커지는 배열 금지). 모델은 `app/routers/chat/models.py`의 `ChatMessage`.

| 필드             | 타입                                                     | 필수 | 설명                                                                                                   |
| ---------------- | -------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------ |
| `_id`            | ObjectId                                                 | O    | 기본 키. 생성 순서 정렬과 히스토리 커서(`before`)로 쓴다                                               |
| `user_id`        | ObjectId                                                 | O    | `users._id` 참조 (질문한 사람)                                                                         |
| `question`       | string                                                   | O    | 질문. 앞뒤 공백을 뺀 값을 저장한다. 1~2,000 코드 포인트                                                |
| `answer`         | string \| null                                           |      | 답변 전체. `completed`일 때만 값이 있다 (빈 문자열일 수 있음). 그 밖에는 null                          |
| `sources`        | int[]                                                    | O    | 참고 페이지 번호 (1부터, 중복 없이 오름차순). `completed` 전에는 빈 배열. 페이지 수만큼만 커진다       |
| `status`         | `"queued"` \| `"processing"` \| `"completed"` \| `"failed"` | O    | 처리 상태 (기본 `queued`). 아래 "상태 전이"                                                            |
| `pending`        | bool                                                     | O    | 미완료(`queued`/`processing`)이면 true, 끝나면 false. 사용자당 미완료 1건을 DB에서 보장하는 용도(내부 필드, API에 노출 안 함) |
| `error_code`     | string(enum) \| null                                     |      | 실패 사유 코드. `failed`일 때만 값이 있다. 아래 "error_code"                                           |
| `created_at`     | datetime                                                 | O    | 접수 시각. TTL 기준                                                                                    |
| `started_at`     | datetime \| null                                         |      | 처리 시작 시각 (`processing`으로 바뀐 때)                                                              |
| `completed_at`   | datetime \| null                                         |      | 처리 종료 시각 (`completed`/`failed`로 바뀐 때)                                                        |
| `schema_version` | int                                                      | O    | 스키마 버전 (현재 1)                                                                                   |

**인덱스**

| 키                        | 옵션                                                         | 이유                                                                                                     |
| ------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `(user_id, _id desc)`     |                                                              | 내 히스토리 최신순 조회와 `before` 커서 (`{user_id, _id: {$lt: before}}` 정렬 `_id desc`). 이어 묻기의 바로 앞 대화 조회도 쓴다 (#101, `docs/chat-followup.md` 2장) |
| `user_id`                 | unique, partial (`pending: true`인 문서만)                   | 사용자당 미완료 1건을 원자적으로 보장. 두 번째 미완료 문서 insert는 DuplicateKeyError → 409              |
| `(status, created_at)`    |                                                              | 전체 대기열 개수(`status in [queued, processing]`, 503 판단), 시작 시 복구(`queued`를 오래된 순으로 다시 큐에) |
| `created_at`              | TTL (`expireAfterSeconds=7776000`, 90일)                     | 90일 지난 기록 자동 삭제 (D3)                                                                            |

- partial 필터는 `{pending: {$eq: true}}`처럼 등호만 쓴다 (`$in` 필터는 MongoDB 버전에 따라 지원이 다르므로 쓰지 않는다).
- TTL 값을 바꾸려면 인덱스를 다시 만들거나 `collMod`를 써야 한다. 그래서 설정 키로 두지 않고 코드 상수로 둔다.

**상태 전이**

```
          (POST 접수)                워커가 원자적으로 가져감
 (없음) ─────────────▶ queued ───────────────────────────────▶ processing ──성공──▶ completed
                         │   (앱 재시작: 다시 큐에 넣음)            │
                         │                                          ├──실패──▶ failed(llm_timeout | llm_unavailable | internal_error)
                         │                                          └──앱 재시작 시 남아 있음──▶ failed(server_restarted)
```

| 전이                          | 조건과 갱신 필드                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 생성 → `queued`               | `pending=true`, `answer=null`, `sources=[]`, `error_code=null`, `started_at=null`, `completed_at=null`                  |
| `queued` → `processing`       | `find_one_and_update({_id, status: "queued"}, {status: "processing", started_at: now})`. 갱신 결과가 없으면 처리하지 않는다 (중복 처리 방지) |
| `processing` → `completed`    | `{_id, status: "processing"}` 조건. `answer`, `sources`, `completed_at=now`, `pending=false`                            |
| `processing` → `failed`       | `{_id, status: "processing"}` 조건. `error_code`, `completed_at=now`, `pending=false`. 오류 원문은 이 문서에도 `service_logs`에도 저장하지 않는다 |
| 시작 시 `processing` → `failed` | `error_code=server_restarted`, `completed_at=now`, `pending=false`                                                   |

- `completed`, `failed`는 끝 상태다. 다시 바뀌지 않는다. "다시 질문"은 새 문서를 만든다.
- `queued`는 실패로 바꾸지 않는다. 앱이 다시 뜨면 `created_at` 순으로 다시 큐에 넣는다.
- **[가정]** API는 단일 프로세스다. 프로세스가 여럿이 되면 "시작 시 `processing` → `failed`"가 다른 프로세스의 작업을 끊으므로, 그때는 처리 프로세스 식별자나 lease 필드를 추가해야 한다.

**error_code**

| 값                 | 뜻                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------- |
| `llm_timeout`      | RAG 처리(검색 + 생성)가 `LLM_TIMEOUT_SECONDS`(기본 600초)를 넘김                        |
| `llm_unavailable`  | Ollama 또는 Chroma에 연결하지 못했거나 그 서버가 오류 응답을 줌                          |
| `server_restarted` | 처리 중에 API가 다시 시작됨                                                            |
| `internal_error`   | 그 밖의 예상하지 못한 오류                                                             |

- 클라이언트는 모르는 값을 받으면 기본 실패 문구를 보여 준다. 값은 나중에 늘어날 수 있다 (늘리는 것은 호환 변경으로 본다).

**규칙**

- 조회는 항상 `user_id = 현재 사용자` 조건을 붙인다. 다른 사람의 메시지는 어떤 API로도 돌려주지 않는다.
- 사용자당 미완료 1건(409)은 partial unique 인덱스로 보장한다. 전체 대기열 20건(503)은 insert 전에 개수를 세서 판단한다. 단일 프로세스에서는 접수 처리를 프로세스 안의 lock으로 감싸 상한을 넘지 않게 한다.
- 회원을 삭제하면 그 사용자의 메시지도 함께 지운다 (api_keys와 같은 규칙).
- 대화 기록 삭제 API는 없다 (D2). 90일 TTL로만 지운다.

## mqtt_clients

브라우저용 MQTT 계정(Mosquitto Dynamic Security의 client) 발급 기록 (#49). 계정의 원본은 브로커(`dynamic-security.json`)이고,
이 컬렉션은 "어떤 계정을 언제 만들었는지"를 기억해 만료 계정을 브로커에서 지우는 데 쓴다. 모델은 `app/routers/chat/models.py`의 `MqttClient`. 브로커 운영은 `docs/mqtt.md`.

| 필드         | 타입     | 필수 | 설명                                                                             |
| ------------ | -------- | ---- | -------------------------------------------------------------------------------- |
| `_id`        | ObjectId | O    | 기본 키                                                                          |
| `user_id`    | ObjectId | O    | `users._id` 참조                                                                 |
| `username`   | string   | O    | Dynamic Security client 이름. `coopsense-user-{userId}-{난수 16 hex}`            |
| `client_id`  | string   | O    | 그 계정에 묶은 MQTT client ID (`username`과 같은 값)                              |
| `created_at` | datetime | O    | 발급 시각                                                                        |
| `expires_at` | datetime | O    | 정리 대상이 되는 시각 (`created_at + MQTT_CLIENT_TTL_HOURS`)                     |

- **비밀번호는 저장하지 않는다** (해시도 저장하지 않는다. 브로커만 가진다).

**인덱스**

| 키                     | 옵션   | 이유                                                                                   |
| ---------------------- | ------ | -------------------------------------------------------------------------------------- |
| `username`             | unique | 계정 중복 방지, 정리 작업에서 조회                                                     |
| `(user_id, created_at)`|        | 사용자별 계정 개수 확인과 가장 오래된 계정 정리, 회원 삭제·비활성화 시 일괄 삭제       |
| `expires_at`           |        | 만료 계정 정리 작업. 브로커 계정을 먼저 지운 뒤 문서를 지워야 하므로 TTL은 쓰지 않는다 |

**규칙**

- 정리 작업(API 안의 주기 작업)은 `expires_at`이 지난 문서마다 브로커에 `deleteClient`를 보내고, 성공하거나 "없는 client" 응답이면 문서를 지운다. 브로커가 내려가 있으면 다음 주기에 다시 한다.
- 한 사용자의 계정이 `MQTT_CLIENTS_PER_USER`개를 넘으면 가장 오래된 것부터 브로커와 이 컬렉션에서 지운다.
- 회원 삭제·비활성화 시 그 사용자의 계정을 모두 브로커에서 지우고 문서도 지운다 (PRD F-S2, F-S7). 사용자 역할(role) `coopsense-user-{userId}`는 회원 삭제 때만 지운다.

## service_logs

> #59에서 추가.

API의 로그. 우리 코드는 `LOG_LEVEL` 이상, 외부 라이브러리는 그중 WARNING 이상만 저장한다. 관리자 페이지에서 조회한다. 모델은 `app/routers/admin_logs/models.py`의 `ServiceLog`. 저장 방법은 `docs/admin-logs.md`.

| 필드                       | 타입                                       | 필수 | 설명                                                                        |
| -------------------------- | ------------------------------------------ | ---- | --------------------------------------------------------------------------- |
| `_id`                      | ObjectId                                   | O    | 로그를 대기열에 넣을 때 만든다. 최신순 정렬과 커서(`before`)로 쓴다         |
| `source`                   | string                                     | O    | 로그를 남긴 서비스. 지금은 `api` 하나                                       |
| `level`                    | `"DEBUG"` \| `"INFO"` \| `"WARNING"` \| `"ERROR"` \| `"CRITICAL"` | O    | 수준                                                                        |
| `occurred_at`              | datetime                                   | O    | 로그가 생긴 시각 (저장한 시각이 아님). TTL 기준                             |
| `logger`                   | string                                     | O    | 로거 이름. 200자까지                                                        |
| `message`                  | string                                     | O    | 원문을 뺀 문장. 1,000자까지                                                 |
| `location`                 | object                                     | O    | 로그를 남긴 위치. `file`(200자까지), `line`(int), `function`(100자까지)     |
| `exception`                | object \| null                             |      | 예외가 없으면 null                                                          |
| `exception.type`           | string                                     | O    | 예외 종류. 200자까지                                                        |
| `exception.causes`         | string[]                                   | O    | 원인이 된 예외의 종류. 바로 앞 원인부터 5개까지                             |
| `exception.frames`         | object[]                                   | O    | 예외가 지나온 위치 (`location`과 같은 모양). 예외가 난 곳이 마지막. 30개까지 |
| `exception.omitted_frames` | int                                        | O    | 가운데에서 줄인 위치의 수 (기본 0)                                          |
| `request`                  | object \| null                             |      | 처리하지 못한 예외에만 있다. `method`(20자까지), `path`(200자까지)          |
| `schema_version`           | int                                        | O    | 스키마 버전 (현재 1)                                                        |

`exception.*`의 필수 표시는 `exception`이 있을 때의 것이다.

**인덱스**

| 키            | 옵션                                                               | 이유                                          |
| ------------- | ------------------------------------------------------------------ | --------------------------------------------- |
| `_id`         | 기본                                                               | 최신순 정렬과 `before` 커서                   |
| `occurred_at` | TTL (`expireAfterSeconds=2592000`, 30일), 이름 `occurred_at_ttl`   | 30일 지난 로그 자동 삭제. 기간 필터에도 쓴다  |

- 수준과 검색어의 인덱스는 만들지 않는다. 30일치가 수만 건 정도로 예상되어 훑어도 된다. 부분 일치 검색은 인덱스의 도움을 거의 받지 못한다.
- TTL 값은 `chat_messages`처럼 코드 상수로 둔다.

**규칙**

- **예외 원문, 외부 서비스의 응답, 질문과 답변, 이름, 이메일, 접속 정보는 저장하지 않는다.** 회원, 메시지, API 키의 내부 ID는 저장할 수 있다.
- 바꾸거나 지우는 API는 없다. 회원을 삭제해도 로그는 지우지 않고 TTL로만 지운다.

## 설계 원칙

- 새 필드는 기본값이 있는 선택 필드로 추가해 기존 문서와 호환시킨다.
- 구조가 크게 바뀌면 `schema_version`을 올리고 `scripts/migrations/`에 마이그레이션 스크립트를 둔다.
- 배열이 무한히 커질 수 있는 데이터는 embed하지 않는다 (문서 최대 16MB).
- 응답용 스키마(`schemas.py`)와 DB 모델(`models.py`)은 분리한다. `token_hash` 같은 내부 필드를 API로 노출하지 않는다.
- 쿼리 패턴이 새로 생기면 인덱스를 함께 설계하고 이 문서에 추가한다.

## 변경 이력

| 날짜       | 변경 내용                                                 | schema_version |
| ---------- | --------------------------------------------------------- | -------------- |
| 2026-12-03 | 최초 작성 (users, identities, refresh_tokens)             | 1              |
| 2026-12-04 | users.disabled_reason, refresh_tokens.user_id 인덱스 추가 | 1              |
| 2026-12-10 | api_keys 컬렉션 추가                                      | 1              |
| 2026-12-21 | chat_messages, mqtt_clients 컬렉션 추가 (#49)             | 1              |
| 2026-12-30 | service_logs 컬렉션 추가 (#59)                            | 1              |
| 2026-12-30 | service_logs의 level에 INFO, DEBUG 추가 (#111)            | 1              |
