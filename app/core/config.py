from datetime import datetime, time, timedelta

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class VmUrlError(Exception):
    """VM_URL에 계정이 들어 있음

    ValueError로 만들면 pydantic이 ValidationError로 바꾸면서 입력값(비밀번호)을
    메시지에 넣는다. ValueError가 아닌 예외는 그대로 올라가므로 값이 드러나지 않는다.
    """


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

    # 로그 (DEBUG, INFO, WARNING, ERROR). log_level은 DB 저장에도 적용된다. 날짜별 파일 coopsense-YYYY-MM-DD.log 를 log_dir에 남긴다.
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

    # VictoriaMetrics 조회 (#65). 기본 주소만 적는다 (/api/v1/... 은 붙이지 않는다).
    vm_url: str = "http://localhost:8428"
    # HTTP Basic 계정. 비우면 인증 없이 호출한다. 주소 안에 계정을 넣지 않는다.
    vm_username: str = ""
    vm_password: str = ""
    # 시세 API 요청 하나가 VM을 기다리는 전체 시간(초). 넘으면 503
    vm_timeout_seconds: float = Field(default=5, gt=0)
    # 장 시작·종료 시각 (KST, HH:MM). stock-agent의 market.open/close와 같아야 한다.
    stock_market_open: time = time(9, 0)
    stock_market_close: time = time(15, 30)

    # MCP (#91). 접속할 수 있는 호스트 이름을 쉼표로 적는다. localhost와 127.0.0.1은 항상 허용한다.
    # 목록 타입은 빈 값(KEY=)이면 앱이 뜨지 않으므로 문자열로 받고, 틀린 항목은 server.py가 거른다.
    mcp_allowed_hosts: str = ""

    # 채팅의 시세 답변 (#94). 켜면 관심 종목의 시세를 묻는 질문에 시세로 답한다.
    chat_stock_enabled: bool = False
    # 채팅 워커가 접속할 자기 자신의 MCP 주소. 127.0.0.1과 localhost가 아니면 시세 답변만 꺼진다.
    mcp_internal_url: str = "http://127.0.0.1:8000/api/v1/mcp"
    # 시세 질문의 LLM 입력 크기(토큰). 도구 결과의 글자 수 상한이 8192를 전제로 한다.
    chat_stock_num_ctx: int = Field(default=8192, ge=8192)

    # 채팅의 이어 묻기 (#101). 켜면 바로 앞의 대화를 보고 질문을 완전하게 바꿔 쓴 뒤 답한다.
    chat_followup_enabled: bool = False

    @field_validator("vm_url")
    @classmethod
    def check_vm_url(cls, value: str) -> str:
        """계정이 든 주소를 거절하고 끝의 /를 뗀다."""
        # 스킴을 빠뜨린 주소(user:pw@host)도 걸리도록 @가 있는지만 본다.
        if "@" in value:
            raise VmUrlError(
                "VM_URL에 계정을 넣을 수 없습니다. "
                "VM_USERNAME과 VM_PASSWORD에 따로 적으세요."
            )
        return value.rstrip("/")

    @field_validator("chat_stock_enabled", "chat_followup_enabled", mode="before")
    @classmethod
    def empty_is_disabled(cls, value: object) -> object:
        """.env에 빈 값으로 적으면 끈 것으로 본다."""
        return False if value == "" else value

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

    @model_validator(mode="after")
    def check_market_hours(self) -> "Settings":
        """1분 간격 시세가 500지점을 넘지 않도록 장 시간을 제한한다."""
        opening, closing = self.stock_market_open, self.stock_market_close
        if opening.tzinfo or closing.tzinfo:
            raise ValueError("장 시각은 시간대 없이 KST로 적어야 합니다.")
        length = datetime.combine(datetime.min, closing) - datetime.combine(
            datetime.min, opening
        )
        if not timedelta(0) < length <= timedelta(minutes=500):
            raise ValueError(
                "stock_market_close는 stock_market_open보다 늦고 "
                "차이가 500분 이하여야 합니다."
            )
        return self


settings = Settings()
