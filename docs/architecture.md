# 시스템 구성도 (초안)

coopsense가 어떤 프로그램으로 이루어지고, 서로 어떻게 통신하는지 정리한다. 세부 설정은 각 문서를 본다.

## 1. 전체 구성

```mermaid
flowchart TB
    user(["사용자 브라우저"])
    admin(["관리자 브라우저"])
    mcpclient(["MCP 클라이언트<br/>Claude Code 등"])

    subgraph compose["coopsense (docker compose)"]
        web["web<br/>nginx + React · 5174"]
        manage["manage<br/>nginx + React · 5173"]
        api["api<br/>FastAPI · 8000"]
        agent["stock-agent<br/>Go"]
    end

    subgraph infra["공용 인프라 (따로 띄움)"]
        mongo[("MongoDB")]
        mosquitto["Mosquitto<br/>MQTT 브로커"]
        chroma[("Chroma<br/>벡터 DB")]
        ollama["Ollama<br/>qwen2.5"]
        vm[("VictoriaMetrics<br/>시계열 DB")]
    end

    subgraph external["외부 서비스"]
        google["Google OAuth"]
        kis["한국투자증권<br/>Open API"]
    end

    user -->|HTTP| web
    admin -->|HTTP| manage
    web -->|"/api"| api
    manage -->|"/api"| api
    mcpclient -->|"/api/v1/mcp (API 키)"| api
    user <-.->|"채팅 알림 (WebSocket)"| mosquitto

    api -->|데이터 저장| mongo
    api -->|"알림 발송, 계정 관리"| mosquitto
    api -->|문서 검색| chroma
    api -->|답변 생성| ollama
    api -->|로그인| google
    api -->|시세 읽기| vm

    agent -->|"관심 종목 조회 (API 키)"| api
    agent -->|시세 조회| kis
    agent -->|시세 기록| vm
```

| 구성 요소 | 역할 | 관련 문서 |
|---|---|---|
| `web` | 일반 사용자 화면. nginx가 정적 파일을 주고 `/api/`를 `api`로 넘긴다 | [web/CLAUDE.md](../web/CLAUDE.md) |
| `manage` | 관리자 화면. 구성은 `web`과 같다 | [manage/CLAUDE.md](../manage/CLAUDE.md) |
| `api` | REST API, 인증, 채팅 워커(문서 질문은 RAG, 시세 질문은 자기 자신의 시세 MCP), 시세 MCP. 프로세스 하나로 실행한다 | [app/CLAUDE.md](../app/CLAUDE.md), [chat-stock.md](chat-stock.md) |
| MCP 클라이언트 | 사용자 PC의 Claude Code 등. API 키로 관심 종목의 시세를 조회한다 | [mcp.md](mcp.md) |
| `stock-agent` | 장 중에 관심 종목의 현재가를 주기적으로 모은다 | [stock-agent/CLAUDE.md](../stock-agent/CLAUDE.md) |
| MongoDB | 사용자, 관심 종목, API 키, 채팅 기록, `api`의 경고와 오류 로그(30일, 예외 원문 제외) | [database.md](database.md), [admin-logs.md](admin-logs.md) |
| Mosquitto | 채팅 결과를 브라우저에 알린다 | [mqtt.md](mqtt.md) |
| Chroma, Ollama | 문서 검색과 답변 생성 | [rag.md](rag.md) |
| VictoriaMetrics | 주식 시세 저장. `stock-agent`가 기록하고 `api`가 읽는다 | [stock-agent/CLAUDE.md](../stock-agent/CLAUDE.md), [stock-prices.md](stock-prices.md) |

- 브라우저가 Mosquitto에 접속하는 주소는 `MQTT_PUBLIC_URL`이다. 비워 두면 현재 사이트의 `/mqtt`로 접속하고, web nginx가 브로커로 넘긴다.
- web의 주식 화면은 `api`가 VictoriaMetrics에서 읽은 시세를 보여준다. 브라우저는 VictoriaMetrics에 직접 접속하지 않는다. 접속하지 못하면 시세 API만 503이다.
- 시세는 수집을 시작한 뒤의 것만 있다. 수집하지 않는 종목은 "수집된 시세 없음"으로 보인다.

## 2. 채팅 흐름

질문은 바로 접수하고, 답변은 백그라운드에서 만든 뒤 MQTT로 알린다. 원본은 항상 MongoDB에 있다.

```mermaid
sequenceDiagram
    participant B as 브라우저
    participant A as api
    participant D as MongoDB
    participant M as Mosquitto
    participant R as Chroma · Ollama

    B->>A: 접속 정보 요청
    A->>M: 브라우저용 임시 계정 생성
    A-->>B: 계정, 토픽
    B->>M: 접속, 내 토픽 구독
    B->>A: 질문 전송
    A->>D: 질문 저장 (queued)
    A-->>B: 202 접수됨
    A->>D: 상태 변경 (processing)
    A->>R: 문서 검색, 답변 생성
    R-->>A: 답변
    A->>D: 답변 저장 (completed)
    A->>M: 결과 알림
    M-->>B: 결과 알림
    Note over B,A: 미완료 질문이 있으면 30초마다 다시 조회해<br/>알림이 유실돼도 답변이 표시된다
```

위 그림은 문서 질문의 흐름이다. `CHAT_STOCK_ENABLED=true`면(기본은 꺼짐) 워커가 질문을 먼저 분류하고, 관심 종목의 시세 질문은 "문서 검색, 답변 생성" 대신 아래처럼 처리한다. 접수, 저장, 알림은 같다.

1. Ollama가 시세 도구와 조회 조건을 고른다.
2. 워커가 같은 `api`의 `/api/v1/mcp`에 HTTP로 접속해 도구를 부른다. API 키 대신 질문한 사용자를 나타내는 1회용 내부 인증을 쓴다.
3. MCP가 그 사용자의 관심 종목만 VictoriaMetrics에서 조회한다.
4. 가격과 기준 시각은 코드가 조회 결과에서 적고, Ollama는 짧은 설명을 쓴다.

관심 종목이 없을 때처럼 조회할 것이 없으면 Ollama와 MCP를 부르지 않고 정해진 안내로 답한다. 자세한 내용은 [chat-stock.md](chat-stock.md), 내부 인증은 [mcp.md](mcp.md) 11장을 본다.

`CHAT_FOLLOWUP_ENABLED=true`면(기본은 꺼짐) 워커가 분류하기 전에 MongoDB에서 바로 앞의 대화를 읽고, Ollama가 "그럼 한 달은?"을 "삼성전자 1개월 시세"처럼 완전한 질문으로 바꿔 쓴다. 자세한 내용은 [chat-followup.md](chat-followup.md)를 본다.

## 3. 주식 시세 수집과 조회 흐름

수집:

```mermaid
sequenceDiagram
    participant S as stock-agent
    participant K as 한국투자증권
    participant A as api
    participant V as VictoriaMetrics

    S->>K: 오늘이 개장일인지 확인
    S->>A: 관심 종목 조회 (X-API-Key)
    A-->>S: API 키 주인의 관심 종목
    loop 장 중 (기본 09:00~15:30, 30초마다)
        S->>K: 종목별 현재가 조회
        K-->>S: 현재가
        S->>V: 시세 기록 (kr_stock_*)
    end
```

조회 (주식 화면):

```mermaid
sequenceDiagram
    participant B as 브라우저
    participant A as api
    participant D as MongoDB
    participant V as VictoriaMetrics

    B->>A: 최근 시세, 기간별 시세 요청 (로그인 필요)
    A->>D: 본인 관심 종목 확인
    A->>V: 시세 조회
    V-->>A: 수집된 시세
    A-->>B: 가격, 공통 시각 축
    Note over B,A: 최근 시세와 1일, 1주 차트는 60초마다 다시 조회한다
```

자세한 내용은 [stock-prices.md](stock-prices.md)를 본다.

조회 (MCP): 클라이언트가 도구를 부를 때마다 `api`가 API 키(`stocks:read`)를 확인하고, 키 주인의 관심 종목만 VictoriaMetrics에서 조회해 요약을 돌려준다. 서버가 먼저 보내지는 않는다. 자세한 내용은 [mcp.md](mcp.md)를 본다.

## 4. 배포 흐름 (개발계)

```mermaid
flowchart LR
    pr["PR 병합<br/>(main)"] --> actions["GitHub Actions"]
    actions --> runner["개발 서버의<br/>self-hosted runner"]
    config[/"서버의 설정 파일<br/>app.env, stock-agent.yml"/] --> runner
    runner --> base["API 베이스 이미지<br/>확인, 없으면 빌드"]
    base --> up["docker compose<br/>빌드 후 재기동"]
```

자세한 내용은 [deploy.md](deploy.md)를 본다.
