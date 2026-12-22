from pydantic import Field, field_validator, model_validator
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

    # 채팅 (#49). 질문은 백그라운드 큐가 처리한다.
    # RAG 처리(검색 + 생성) 전체 제한 시간(초). 넘기면 llm_timeout으로 실패 처리한다.
    llm_timeout_seconds: float = Field(default=600, gt=0)
    # 동시에 처리할 질문 수. CPU Ollama에서는 동시에 돌리면 둘 다 느려지므로 1을 권한다.
    chat_worker_concurrency: int = Field(default=1, ge=1)
    # 전체 미완료(queued/processing) 질문 상한. 이 이상이면 새 질문을 503으로 거절한다.
    chat_queue_limit: int = Field(default=20, ge=1)

    # MQTT 브로커 (Mosquitto, Dynamic Security). API는 내부망 TCP 리스너로 접속한다.
    mqtt_host: str = "localhost"
    mqtt_port: int = 1883
    # True면 TLS로 접속하고 서버 인증서를 검증한다 (보통 포트 8883). 리스너 설정과 맞아야 한다.
    mqtt_tls: bool = False
    # 결과 알림을 publish 하는 서비스 계정
    mqtt_username: str = ""
    mqtt_password: str = ""
    # 브라우저용 계정을 만들고 지우는 Dynamic Security 관리자 계정 (서비스 계정과 분리)
    mqtt_admin_username: str = ""
    mqtt_admin_password: str = ""
    # 브라우저가 접속할 WebSocket 주소. 비워 두면 웹이 현재 출처로 만든다 (wss://<host>/mqtt).
    mqtt_public_url: str | None = None
    # 토픽 앞부분. 사용자 토픽은 {prefix}/users/{userId}/chat
    mqtt_topic_prefix: str = "coopsense"
    # 관리 명령 응답을 기다리는 시간(초). 넘기면 접속 정보 발급은 503
    mqtt_admin_timeout_seconds: float = Field(default=5, gt=0)
    # 브라우저용 계정을 발급하고 이 시간이 지나면 브로커에서 지운다.
    mqtt_client_ttl_hours: float = Field(default=24, gt=0)
    # 사용자 한 명이 동시에 가질 수 있는 브라우저용 계정 수 (넘으면 오래된 것부터 지운다)
    mqtt_clients_per_user: int = Field(default=10, ge=1)

    @field_validator("mqtt_public_url", mode="before")
    @classmethod
    def empty_url_is_none(cls, value: object) -> object:
        """.env에 빈 값으로 적으면 설정하지 않은 것으로 본다."""
        return None if value == "" else value

    @model_validator(mode="after")
    def check_default_frontend(self) -> "Settings":
        if self.default_frontend not in self.frontend_urls:
            raise ValueError(
                "default_frontend는 frontend_urls에 있는 이름이어야 합니다."
            )
        return self


settings = Settings()
