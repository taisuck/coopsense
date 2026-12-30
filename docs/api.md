## 사람이 읽는 API 설계 문서 (인증 방식, 에러 규칙, 페이징 규칙 등)

계약의 원본은 `docs/openapi.yml`(사용자용)과 `docs/openapi-admin.yml`(관리자용)이다. 이 문서는 여러 API에 걸친 규칙만 적는다.

### 기본

- 기본 경로는 `/api/v1`이다 (`app/main.py`의 `include_router(..., prefix="/api/v1")`).
- 인증은 HttpOnly 쿠키 기반 JWT다. 로그인한 활성 사용자만 쓰는 API는 `CurrentUserDep`로 확인하며, 비로그인·비활성 사용자는 401이다.
- 외부 프로그램은 `X-API-Key` 헤더의 API 키로 인증하며, 키에 필요한 권한이 없으면 403이다. 키를 받는 곳은 `GET /watchlist/stocks`(`watchlist:read`, 쿠키도 가능)와 시세 MCP `/api/v1/mcp`(`stocks:read`, 키만 가능)다. MCP의 계약은 OpenAPI가 아니라 `docs/mcp.md`에 있다.

### 오류 응답

서비스는 도메인 예외를 던지고, `app/main.py`의 핸들러가 상태 코드로 바꾼다. 본문은 `{"detail": "<사용자에게 보여 줄 문구>"}`이다.

| 상태 | 도메인 예외 | 뜻 |
| ---- | ----------- | -- |
| 400 | `BadRequestError` | 요청 내용이 업무 규칙에 맞지 않음 |
| 401 | `UnauthorizedError` | 로그인 필요, 토큰 만료, 비활성 사용자 |
| 403 | `ForbiddenError` | 권한 없음 |
| 404 | `NotFoundError` | 대상이 없음 |
| 409 | `ConflictError` | 현재 상태와 충돌. 상태가 바뀌면 같은 요청이 성공할 수 있다 (예: 채팅에서 답변을 기다리는 질문이 이미 있음) |
| 422 | (FastAPI 검증) | 요청 형식 오류 (필수 값 누락, 타입, 길이, 패턴). 본문은 FastAPI 기본 검증 오류 형식이므로 클라이언트는 상태 코드로만 판단한다 |
| 503 | `ServiceUnavailableError` | 서버 쪽 자원이 일시적으로 부족하거나 의존 서비스(브로커 등)에 연결할 수 없음. 잠시 뒤 다시 시도한다. `Retry-After`는 보내지 않는다 |

- 오류 원문(스택, 내부 주소)은 응답에 넣지 않고 서버 로그 파일에만 남긴다.

### 오래 걸리는 작업: 비동기 접수 (202)

LLM 답변처럼 몇 분 걸리는 작업은 HTTP 연결을 붙잡지 않는다 (#49, `POST /chat/messages`).

1. 요청을 DB에 저장하고 바로 **202 Accepted**와 만들어진 리소스 전체(`status=queued`)를 돌려준다. "접수됨"은 곧 "저장됨"이다.
2. 서버의 백그라운드 워커가 처리하고 상태를 `processing` → `completed`/`failed`로 바꿔 저장한다.
3. 결과는 MQTT 알림으로 빨리 받거나, 조회 API(`GET /chat/messages`)로 받는다. **원본은 조회 API(DB)다.** 알림을 놓치면 조회로 복구한다.

- 실패는 HTTP 오류가 아니라 리소스의 `status=failed`와 `error_code`로 알린다.
- 409와 503은 접수 단계에서만 나며, 그때는 리소스를 만들지 않는다.
  - 409: 이 사용자에게 아직 끝나지 않은 작업이 있음 (사용자당 미완료 1건)
  - 503: 전체 대기열이 가득 참 (`CHAT_QUEUE_LIMIT`)

### 커서 페이징 (before / has_more / next_before)

계속 쌓이는 목록(예: `GET /chat/messages`)은 커서 방식으로 최신순 페이지를 준다.

| 이름 | 위치 | 뜻 |
| ---- | ---- | -- |
| `before` | 쿼리 | 이 ID보다 오래된 항목만. 생략하면 가장 최신부터 |
| `limit` | 쿼리 | 한 페이지 개수 (채팅은 1~50, 기본 20) |
| `items` | 응답 | 최신순(`id` 내림차순) 항목 |
| `has_more` | 응답 | 더 오래된 항목이 있는지 |
| `next_before` | 응답 | 다음 요청의 `before` 값 (이 페이지 마지막 항목의 `id`). `has_more`가 false면 null |

- 서버는 `limit + 1`건을 읽어 `has_more`를 정한다.
- `before`보다 작은 `id`만 오므로 새 항목이 생겨도 페이지 사이에 빠지거나 겹치지 않는다.
- `before`가 다른 사용자의 ID나 지워진 ID여도 커서 값으로만 쓰고 오류를 내지 않는다. 조회는 항상 현재 사용자 조건을 붙인다.
- 다른 목록 API의 페이징 방식은 각 openapi 스펙을 따른다 (확인 필요: 이 규칙으로 통일할지는 정하지 않았다).
