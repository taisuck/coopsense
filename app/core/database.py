from typing import Any

from beanie import init_beanie
from pymongo import AsyncMongoClient

from app.core.config import settings
from app.routers.admin_logs.models import ServiceLog
from app.routers.api_keys.models import ApiKey
from app.routers.auth.models import Identity, RefreshToken, User
from app.routers.chat.models import ChatMessage, MqttClient
from app.routers.stocks.models import Stock
from app.routers.watchlist.models import WatchlistStock


async def init_db() -> AsyncMongoClient[dict[str, Any]]:
    """MongoDB에 연결하고 모델과 인덱스를 초기화한다."""
    client: AsyncMongoClient[dict[str, Any]] = AsyncMongoClient(
        settings.mongodb_url, tz_aware=True
    )
    await init_beanie(
        database=client[settings.mongodb_db],
        document_models=[
            User,
            Identity,
            RefreshToken,
            Stock,
            WatchlistStock,
            ApiKey,
            ChatMessage,
            MqttClient,
            ServiceLog,
        ],
    )
    return client
