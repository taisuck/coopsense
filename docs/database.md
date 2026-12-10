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
```

- 한 사용자가 여러 소셜 계정(구글, 카카오 등)을 연결할 수 있으므로 `identities`를 분리한다.
- 모든 연결은 reference 방식이다. 컬렉션 간 embed는 사용하지 않는다.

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
