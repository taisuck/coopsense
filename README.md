# coopsense

사내 문서를 바탕으로 답하는 AI 채팅과 국내 주식 관심 종목 관리를 제공하는 웹 서비스입니다.

> 이 문서는 초안입니다.

## 주요 기능

- **AI 채팅:** 사내 문서를 검색해 그 내용으로 답하고, 참고한 페이지를 함께 보여줍니다. 답변이 완성되면 화면에 바로 알립니다. 설정(`CHAT_STOCK_ENABLED`, 기본은 꺼짐)을 켜면 관심 종목의 시세를 묻는 질문에도 답합니다. 다른 설정(`CHAT_FOLLOWUP_ENABLED`, 기본은 꺼짐)을 켜면 "그럼 한 달은?"처럼 바로 앞의 대화에 이어서 물을 수 있습니다.
- **관심 종목:** 코스피·코스닥 종목을 관심 목록에 추가하고 관리합니다.
- **시세 수집:** 장 중에 관심 종목의 현재가를 주기적으로 모아 시계열 DB에 기록합니다.
- **주식 차트:** 수집한 시세로 관심 종목의 현재가를 보여주고, 최대 4개 종목의 수익률을 겹쳐 비교합니다.
- **시세 MCP:** Claude Code 같은 MCP 클라이언트에서 API 키로 관심 종목의 현재가와 기간별 요약을 조회합니다.
- **로그인과 API 키:** Google 계정으로 로그인하고, 외부 프로그램용 API 키를 발급합니다.
- **관리자 화면:** 사용자와 API 키를 관리하고, 최근 30일 동안 API에서 난 경고와 오류를 찾아봅니다.

아직 완성되지 않은 부분도 있습니다. manage의 역할·권한, 소셜 인증 설정 화면은 예시 데이터이고, web의 프로필·비밀번호 저장은 준비 중입니다.

## 시스템 구성

```mermaid
flowchart LR
    browser(["브라우저"])

    subgraph compose["coopsense (docker compose)"]
        front["web · manage<br/>React"]
        api["api<br/>FastAPI"]
        agent["stock-agent<br/>Go"]
    end

    subgraph infra["공용 인프라"]
        mongo[("MongoDB")]
        rag["Chroma · Ollama"]
        mosquitto["Mosquitto"]
        vm[("VictoriaMetrics")]
    end

    kis["한국투자증권 API"]

    browser --> front --> api
    api --> mongo
    api -->|"문서 검색, 답변 생성"| rag
    api -->|결과 알림| mosquitto
    api -->|시세 읽기| vm
    mosquitto -.->|실시간 알림| browser
    agent -->|관심 종목 조회| api
    agent -->|시세 조회| kis
    agent -->|시세 기록| vm
```

채팅, 시세 수집과 조회, 배포의 상세 흐름은 [시스템 구성도](docs/architecture.md)에 있습니다.

## 폴더 구조

| 폴더 | 내용 | 기술 |
|---|---|---|
| [`app/`](app) | 백엔드 API | Python 3.14, FastAPI, Beanie, LangChain |
| [`web/`](web) | 사용자 화면 | TypeScript, React, Vite |
| [`manage/`](manage) | 관리자 화면 | TypeScript, React, Vite |
| [`stock-agent/`](stock-agent) | 주식 시세 수집기 | Go |
| [`init/`](init) | 채팅용 문서를 벡터 DB에 넣는 스크립트 | Python |
| [`scripts/`](scripts) | 종목 목록 가져오기, 베이스 이미지 빌드 | Python, Bash |
| [`tests/`](tests) | 백엔드 테스트 | pytest |
| [`docs/`](docs) | 설계와 운영 문서 | |

## 로컬에서 실행하기

### 준비

- Python 3.14, Node.js 22, Go 1.24 (시세 수집기를 실행할 때만)
- 접속할 수 있는 MongoDB, Chroma, Ollama(`qwen2.5` 모델). 채팅 실시간 알림까지 쓰려면 Mosquitto, 주식 시세까지 보려면 VictoriaMetrics도 필요합니다.
- Google OAuth 클라이언트

Chroma에 접속하지 못하면 백엔드가 시작되지 않습니다. 준비 방법은 [docs/rag.md](docs/rag.md)를 보세요.

### 백엔드 (프로젝트 루트에서)

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy app\.env.example app\.env
```

`app/.env`를 환경에 맞게 채웁니다. `JWT_SECRET_KEY`와 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`은 직접 넣어야 합니다.

```powershell
python -m scripts.import_stocks                    # 종목 목록 가져오기 (처음 한 번)
python -m uvicorn app.main:app --reload --port 8000
```

API 문서는 http://localhost:8000/docs 에서 볼 수 있습니다.

### 화면

`web`과 `manage` 폴더에서 각각 실행합니다.

```powershell
copy .env.example .env
npm install
npm run dev
```

사용자 화면은 http://localhost:5174, 관리자 화면은 http://localhost:5173 입니다.

### 시세 수집기 (`stock-agent` 폴더에서)

`config.example.yml`을 `config.yml`로 복사하고 한국투자증권 앱 키, 화면에서 발급한 API 키, VictoriaMetrics 주소를 넣습니다.

```powershell
go run ./src -config config.yml
```

## Docker로 실행하기

`app/.env`와 `stock-agent/config.docker.yml`(예시: `config.docker.example.yml`)을 만든 뒤 프로젝트 루트에서 실행합니다. 공용 인프라는 포함되지 않습니다.

```bash
bash scripts/build-api-base.sh
docker compose -p coopsense up -d --build
```

첫 빌드는 패키지와 임베딩 모델을 받느라 오래 걸릴 수 있습니다.

## 테스트

| 대상 | 폴더 | 명령 |
|---|---|---|
| 백엔드 | 프로젝트 루트 | `pytest`, `ruff check .` (`pip install pytest ruff`와 실행 중인 MongoDB 필요) |
| 화면 | `web`, `manage` | `npm test`, `npm run lint` |
| 시세 수집기 | `stock-agent` | `go test ./...`, `go vet ./...` |

## 개발 절차

1. 이슈를 만들고 담당자를 지정하면 `feature_{이슈번호}_{이슈이름}` 브랜치가 자동으로 생깁니다.
2. 그 브랜치에서 작업하고 `main`으로 PR을 올립니다. `main`에 직접 푸시하지 않습니다.
3. PR이 병합되면 개발 서버에 자동으로 배포됩니다.

`.env`와 `config.yml` 같은 설정 파일에는 비밀 값이 있으므로 커밋하지 않습니다.

## 문서

- [시스템 구성도](docs/architecture.md)
- [API 설계 규칙](docs/api.md), [OpenAPI 명세](docs/openapi.yml), [관리자 API 명세](docs/openapi-admin.yml)
- [데이터베이스](docs/database.md)
- [RAG 구성](docs/rag.md)
- [채팅 알림과 Mosquitto 운영](docs/mqtt.md)
- [시세 조회 설계](docs/stock-prices.md)
- [시세 MCP 접속 방법과 설계](docs/mcp.md)
- [채팅의 시세 답변 설계](docs/chat-stock.md)
- [채팅의 이어 묻기 설계](docs/chat-followup.md)
- [관리자 로그 조회 설계](docs/admin-logs.md)
- [개발계 배포](docs/deploy.md)
