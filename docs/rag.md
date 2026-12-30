# RAG 구성 (원격 Chroma + Ollama)

채팅 답변은 사내 문서를 검색해 그 내용으로만 답하는 RAG 체인으로 만든다.
질문은 `POST /chat/messages`로 접수되고, 채팅 백그라운드 워커(`app/routers/chat/worker.py`)가 RAG 체인을 불러 답변을 만든다.
`CHAT_STOCK_ENABLED=true`면 워커가 질문을 먼저 분류해 관심 종목의 시세 질문은 RAG 체인 대신 시세 도구로 답한다 (#94, [chat-stock.md](chat-stock.md)). 이 문서는 문서 질문만 다룬다.
`CHAT_FOLLOWUP_ENABLED=true`면(기본은 꺼짐) 그 전에 같은 `qwen2.5`가 바로 앞의 대화를 보고 질문을 완전하게 바꿔 쓴다 (#101, [chat-followup.md](chat-followup.md)). RAG 체인에는 바꾼 질문만 들어가고 앞 대화는 들어가지 않는다.
결과는 DB(`chat_messages`)에 저장한 뒤 MQTT로 알린다 ([mqtt.md](mqtt.md)). 예전의 `POST /llm/stream`(SSE)은 #49에서 없앴다.
벡터 DB(Chroma)와 LLM(Ollama)은 공용 인프라로 따로 띄우고, 앱은 주소로 접속한다.

```
[init/run_langchain.py] ──문서 적재──▶ [원격 Chroma 서버]
                                         ▲ 검색 (질문 임베딩은 앱이 계산)
[브라우저] ─POST /chat/messages─▶ [app: chat 워커 → rag_chain] ─┘
                                         │ 프롬프트 + 참고 문서
                                         ▼
                                   [Ollama: qwen2.5]
```

## 구성 요소

| 구성 요소 | 위치 | 설명 |
|---|---|---|
| 벡터 DB | 원격 Chroma 서버 (`CHROMA_DB_*`) | 문서 조각과 임베딩을 저장 |
| 임베딩 모델 | `jhgan/ko-sroberta-multitask` | 한국어 문장 임베딩. 적재와 검색에 **같은 모델**을 써야 한다 |
| LLM | Ollama `qwen2.5` (`OLLAMA_URL`) | `temperature=0`으로 환각을 줄인다 |
| RAG 체인 | `app/core/rag_chain.py` | 검색(k=4) → 프롬프트 → ChatOllama |
| 적재 스크립트 | `init/run_langchain.py` | PDF를 OCR로 읽어 조각내고 Chroma에 넣는다 |

## 환경 변수

`app/.env`에 적는다. 예시는 `app/.env.example`에 있다.

| 키 | 기본값 | 설명 |
|---|---|---|
| `CHROMA_DB_HOST` | `localhost` | Chroma 서버 주소 (호스트 이름만, `http://` 없이) |
| `CHROMA_DB_PORT` | `8000` | Chroma 서버 포트 |
| `CHROMA_DB_TENANT` | `default_tenant` | 테넌트 |
| `CHROMA_DB_DATABASE` | `default_database` | 데이터베이스. 문서를 넣은 곳과 같아야 한다 (개발계: `coopsense`) |
| `CHROMA_DB_COLLECTION_NAME` | `coopsense` | 컬렉션 이름 |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama 서버 주소 |
| `LLM_TIMEOUT_SECONDS` | `600` | 질문 하나의 RAG 처리(검색 + 생성) 전체 제한 시간(초). 넘기면 `failed(llm_timeout)` |

- tenant와 database는 Chroma 서버에 **미리 있어야** 한다. 없으면 앱이 시작되지 않는다.
- database를 잘못 적으면 접속은 되지만 컬렉션을 찾지 못한다. 문서를 넣을 때 쓴 값과 맞춘다.

## 동작 방식

### 앱 시작

`app/core/rag_chain.py`를 불러올 때 다음을 한다.

1. `chromadb.HttpClient`로 Chroma 서버에 접속한다. 만들면서 tenant와 database가 있는지 서버에 확인하므로, **접속하지 못하면 앱이 시작되지 않는다.**
2. 임베딩 모델을 메모리에 올린다. 시간이 걸리므로 docker healthcheck의 `start_period`를 90초로 둔다.
3. `langchain_chroma.Chroma(client=..., collection_name=..., embedding_function=embedding_model)`로 검색기를 만든다.

### 질문 처리

1. 질문을 **앱의 임베딩 모델**로 벡터로 바꿔 Chroma에 보낸다. 컬렉션에 붙은 `embedding_function`은 검색에 쓰이지 않는다.
2. 가까운 문서 4개를 받아 `[출처: N페이지]`를 붙여 프롬프트에 넣는다.
3. ChatOllama가 답을 만든다. 체인 결과는 `{"context", "question", "answer"}`이고, 워커(`generate_answer`)가 답변 전체와 참고 페이지 번호(1부터, 중복 없이 오름차순)를 꺼낸다. 토큰 단위 스트리밍은 하지 않는다.
4. 워커가 답변과 `sources`를 `chat_messages`에 저장하고, 그 사용자 토픽으로 MQTT 알림을 보낸다.

### 타임아웃

- 전체 제한: 워커가 RAG 호출 전체를 `LLM_TIMEOUT_SECONDS`(기본 600초)로 감싼다. 질문을 바꿔 쓰는 시간(#101)도 들어간다. 넘기면 `failed(llm_timeout)`으로 저장한다.
- Ollama HTTP 클라이언트: 동기·비동기 모두 `LLM_TIMEOUT_SECONDS + 30`초 (`OLLAMA_TIMEOUT_SECONDS`). 워커의 제한 시간보다 먼저 끊지 않게 조금 길게 둔다.
- Ollama·Chroma 연결 실패나 오류 응답은 `failed(llm_unavailable)`이 된다 (`classify_error`).

## 문서 넣기

`init/run_langchain.py`는 `app/.env`의 `CHROMA_DB_*`를 읽어 같은 서버, 같은 컬렉션에 문서를 넣는다.
이미 있는 환경 변수가 `.env`보다 우선한다.

```powershell
cd init
..\.venv\Scripts\python.exe run_langchain.py
```

- 입력 파일은 `init/init_data.pdf`이다. `init` 폴더에서 실행한다 (`utils.ocr_loader`를 불러오기 때문).
- 조각 크기는 600자, 겹침은 100자이다.
- 문서 ID는 `출처|페이지|내용`의 SHA-256이다. 같은 내용은 같은 ID가 되어 중복으로 쌓이지 않는다. 다시 넣을 때 이미 있는 ID를 덮어쓰려면 `col.add` 대신 `col.upsert`를 쓴다.
- Chroma 쪽 임베딩은 `SentenceTransformerEmbeddingFunction`으로 계산한다. 앱의 `HuggingFaceEmbeddings`와 같은 모델, 같은 설정(정규화 안 함)이라 같은 벡터가 나온다.

## 배포 (개발계)

- `docker-compose.yml`은 Chroma를 띄우지 않는다. MongoDB, Ollama와 같이 공용 인프라로 보고 주소만 `app/.env`에 적는다.
- 예전에는 로컬 폴더(`data/chroma_langchain_db`)를 볼륨으로 붙였지만, 원격 서버로 옮기면서 볼륨과 배포 워크플로의 폴더 확인(`CHROMA_DIR`)을 없앴다.
- 서버의 설정 파일(`/opt/coopsense/config/app.env`)에 `CHROMA_DB_*`를 추가해야 한다.
- 컨테이너에서 Chroma 서버 이름(예: Tailscale 주소)을 풀 수 있어야 한다. 같은 서버에 있다면 `host.docker.internal`을 쓴다.

## 문제 해결

| 증상 | 원인과 확인 |
|---|---|
| 앱이 시작되지 않고 `ValueError`(tenant/database) | Chroma 서버에 접속할 수 없거나 tenant/database가 없다. `CHROMA_DB_HOST`/`PORT`와 서버 상태를 확인한다 |
| `Collection ... does not exist` | `CHROMA_DB_DATABASE`나 `CHROMA_DB_COLLECTION_NAME`이 문서를 넣은 곳과 다르다 |
| 답변이 늘 "찾을 수 없습니다" | 컬렉션이 비었거나 임베딩 모델이 다르다. 아래 코드로 문서 수를 확인한다 |
| 답변이 오래 걸리거나 끊김 | Ollama 서버에 모델이 없거나 느리다. `ollama list`로 `qwen2.5`를 확인한다. 처리 제한은 `LLM_TIMEOUT_SECONDS`(기본 600초), Ollama 클라이언트는 그보다 30초 길다 |
| 질문이 `failed(llm_timeout)`으로 끝남 | CPU Ollama에서 첫 질문의 모델 로딩이나 긴 답변 생성이 제한 시간을 넘었다. 로그의 "채팅 처리 실패" 줄을 보고, 필요하면 `LLM_TIMEOUT_SECONDS`를 늘린다 |

문서 수 확인:

```python
import chromadb
from app.core.config import settings as s

client = chromadb.HttpClient(host=s.chroma_db_host, port=s.chroma_db_port,
                             tenant=s.chroma_db_tenant, database=s.chroma_db_database)
print(client.get_collection(s.chroma_db_collection_name).count())
```

## 테스트

`tests/conftest.py`가 `app.core.rag_chain`을 가짜 모듈로 바꾸므로, 테스트에서는 Chroma와 Ollama에 접속하지 않는다.
