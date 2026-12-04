# coopsense

FastAPI 기반 백엔드. LLM 연동 API와 openAPI를 제공한다.

## 기술 스택

- Python 3.14, FastAPI, Uvicorn
- SQLAlchemy 2.0 (async) + asyncpg, Alembic
- pydantic-settings (설정), pytest (테스트)

## 명령어 (프로젝트 루트 C:\workspace\coopsense 에서 실행)

- 가상환경: `.venv\Scripts\activate`
- 서버 실행: `python -m uvicorn app.main:app --reload --port 8000`
- 테스트: `pytest`
- 린트/포맷: `ruff check .` / `ruff format .`
- 마이그레이션 생성: `alembic revision --autogenerate -m "메시지"`
- 마이그레이션 적용: `alembic upgrade head`

## 구조

app/
├── main.py # 앱 생성, lifespan, 라우터 등록, 예외 핸들러
├── core/ # config, database, 공통 유틸
└── routers/ # openapi routers
└── llm/
├── router.py # HTTP 입출력만 담당
├── schemas.py # Pydantic 요청/응답
└── service.py # 비즈니스 로직
└── ... # router

## 아키텍처 규칙

- 의존 방향: Router → Service → Repository (역방향 import 금지)
- 서비스에서 `HTTPException`을 쓰지 않는다. 도메인 예외를 던지고 `main.py`의 핸들러에서 HTTP 응답으로 변환한다.
- 응답은 항상 Pydantic 스키마(`response_model`)를 쓰고 ORM 모델을 직접 반환하지 않는다.
- DB 세션은 `Depends(get_db)`로만 받는다. commit은 서비스 계층에서 한다.
- `async def` 안에서 블로킹 I/O(`requests`, 동기 DB 드라이버 등) 호출 금지.

## 코딩 컨벤션

- 타입 힌트 필수, `Annotated` 의존성 별칭 사용 (예: `UserServiceDep`)
- import는 `from app.xxx import ...` 절대 경로만 사용 (상대 경로 금지)
- 라우터 파일에서 객체를 가져올 때는 `from app.routers.llm.router import router as llm_router`처럼 모듈 안의 객체를 직접 import한다.
- 주석과 docstring은 한국어로 작성한다.

## 환경 설정

- 설정은 `.env`에서 읽는다 (`app/core/config.py`). 필요한 키: `DATABASE_URL`, ...
- `.env`는 절대 커밋하지 않는다. 새 키를 추가하면 `.env.example`도 같이 갱신한다.

## 주의사항

- 파일을 직접 실행(`python app\main.py`)하면 `No module named 'app'` 오류가 난다. 항상 루트에서 `-m`으로 실행한다.
- 운영 DB 대상으로 마이그레이션을 실행하지 않는다.
- 테스트 없이 `main.py`의 라우터 등록 순서를 바꾸지 않는다.

## 참고 문서

- DB 스키마와 인덱스: @docs/database.md
- openapi 스펙: @docs/openapi.yml, @docs/openapi-admin.yml
