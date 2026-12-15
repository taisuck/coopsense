# coopsense

FastAPI 기반 백엔드. LLM 연동 API와 openAPI를 제공한다.

## 기술 스택

- Python 3.14, FastAPI, Uvicorn
- MongoDB, Beanie ODM (PyMongo Async)
- pydantic-settings (설정), pytest (테스트)

## 명령어 (프로젝트 루트 C:\workspace\coopsense 에서 실행)

- 가상환경: `.venv\Scripts\activate`
- 서버 실행: `python -m uvicorn app.main:app --reload --port 8000`
- 테스트: `pytest`
- 린트/포맷: `ruff check .` / `ruff format .`

## 구조

```
app/
├── main.py              # 앱 생성, lifespan, 라우터 등록, 예외 핸들러
├── core/                # config, database, 공통 유틸
└── routers/             # OpenAPI 항목별 폴더
    └── {항목}/          # 예: auth, users, admin_users, llm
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
- 라우터 파일에서 객체를 가져올 때는 `from app.routers.llm.router import router as llm_router`처럼 모듈 안의 객체를 직접 import한다.
- 주석과 docstring은 한국어로 작성한다.

## 환경 설정

- 설정은 `.env`에서 읽는다 (`app/core/config.py`). 필요한 키: `MONGODB_URL`, `MONGODB_DB`, `OLLAMA_URL`, ...
- `OLLAMA_URL`은 `app/core/rag_chain.py`의 `ChatOllama` `base_url`로 쓴다. 기본값은 `http://localhost:11434`이다.
- RAG 벡터 DB는 원격 Chroma 서버를 쓴다. `CHROMA_DB_HOST`, `CHROMA_DB_PORT`, `CHROMA_DB_TENANT`, `CHROMA_DB_DATABASE`, `CHROMA_DB_COLLECTION_NAME`으로 정하고, 앱 시작 때 접속하지 못하면 앱이 뜨지 않는다. 자세한 내용은 @docs/rag.md
- `.env`는 절대 커밋하지 않는다. 새 키를 추가하면 `.env.example`도 같이 갱신한다.
- 로그는 `app/core/logger.py`가 콘솔과 날짜별 파일 `{LOG_DIR}/coopsense-YYYY-MM-DD.log`(KST)에 남긴다. 로거는 `logging.getLogger(__name__)`으로 만든다.
  - `LOG_LEVEL`은 우리 코드(`app.*`)에만 적용되고, 외부 라이브러리는 INFO 이상만 남는다.

## 주의사항

- 파일을 직접 실행(`python app\main.py`)하면 `No module named 'app'` 오류가 난다. 항상 루트에서 `-m`으로 실행한다.
- 운영 DB 대상으로 마이그레이션 스크립트(`scripts/migrations/`)를 실행하지 않는다.
- 테스트 없이 `main.py`의 라우터 등록 순서를 바꾸지 않는다.

## 참고 문서

- DB 스키마와 인덱스: @docs/database.md
- RAG(원격 Chroma, Ollama) 구성: @docs/rag.md
- openapi 스펙: @docs/openapi.yml, @docs/openapi-admin.yml
