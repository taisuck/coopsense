from collections.abc import AsyncIterator

from sqlalchemy import MetaData
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

# 제약조건 이름 규칙 (Alembic 마이그레이션에서 이름이 일관되게 생성됨)
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """모든 ORM 모델의 부모 클래스"""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


engine = create_async_engine(
    settings.database_url,
    echo=settings.db_echo,                  # SQL 로그 출력 여부
    pool_size=settings.db_pool_size,        # 풀에 유지할 커넥션 수
    max_overflow=settings.db_max_overflow,  # 초과 허용 커넥션 수
    pool_pre_ping=True,                     # 사용 전에 끊긴 커넥션 확인
    pool_recycle=1800,                      # 30분 지난 커넥션은 재생성
)

SessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    autoflush=False,         # 쿼리 전 자동 flush 끔
    expire_on_commit=False,  # commit 후 속성 접근 시 재조회 방지
)


async def get_db() -> AsyncIterator[AsyncSession]:
    """요청마다 세션을 하나 생성한다.

    commit은 서비스 계층에서 수행하며,
    commit되지 않은 변경은 세션이 닫힐 때 롤백된다.
    """
    async with SessionLocal() as session:
        yield session