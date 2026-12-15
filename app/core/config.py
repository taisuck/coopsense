from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # 루트에서 실행하므로 app/.env를 기본으로 읽고, 루트 .env가 있으면 그 값을 우선한다.
    model_config = SettingsConfigDict(
        env_file=("app/.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # MongoDB
    mongodb_url: str = "mongodb://localhost:27017"
    mongodb_db: str = "coopsense"

    # 토큰과 쿠키
    jwt_secret_key: str = Field(min_length=32)
    access_token_minutes: int = 15
    refresh_token_days: int = 14
    cookie_secure: bool = True

    # 구글 로그인
    google_client_id: str = Field(min_length=1)
    google_client_secret: str = Field(min_length=1)
    google_redirect_uri: str = "http://localhost:8000/api/v1/auth/google/callback"

    # 프론트엔드
    # 로그인을 마치고 돌아갈 프론트엔드 주소. 로그인 시작 때 ?app=이름 으로 고른다.
    # 환경 변수에는 JSON 객체로 적는다. 목록에 없는 이름은 거절하므로 다른 사이트로 보낼 수 없다.
    frontend_urls: dict[str, str] = {
        "web": "http://localhost:5174",
        "manage": "http://localhost:5173",
    }
    # ?app=을 생략했을 때 돌아갈 프론트엔드 (frontend_urls의 이름)
    default_frontend: str = "web"
    # CORS와 Origin 검증에서 허용할 주소 (환경 변수에는 JSON 배열로 적는다)
    allowed_origins: list[str] = [
        "http://localhost:5174",
        "http://localhost:5173",
        "http://localhost:8000",
    ]

    # 로그 (DEBUG, INFO, WARNING, ERROR). 날짜별 파일 coopsense-YYYY-MM-DD.log 를 log_dir에 남긴다.
    log_level: str = "INFO"
    log_dir: str = "logs"

    # Ollama 서버 주소 (RAG 답변을 만드는 ChatOllama의 base_url)
    ollama_url: str = "http://localhost:11434"

    # 원격 Chroma 서버 (RAG 벡터 DB). 문서를 넣을 때(init/run_langchain.py)와 같은 값을 쓴다.
    chroma_db_host: str = "localhost"
    chroma_db_port: int = 8000
    chroma_db_tenant: str = "default_tenant"
    chroma_db_database: str = "default_database"
    chroma_db_collection_name: str = "coopsense"

    @model_validator(mode="after")
    def check_default_frontend(self) -> "Settings":
        if self.default_frontend not in self.frontend_urls:
            raise ValueError(
                "default_frontend는 frontend_urls에 있는 이름이어야 합니다."
            )
        return self


settings = Settings()
