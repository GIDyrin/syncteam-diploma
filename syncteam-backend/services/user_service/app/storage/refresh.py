"""Хранение refresh-токенов в Redis"""
import logging
import secrets
from uuid import UUID

import redis.asyncio as redis

from app.config import settings


log = logging.getLogger(__name__)

KEY_PREFIX = "refresh:"

_redis: redis.Redis | None = None


def get_redis() -> redis.Redis:
    global _redis
    if _redis is None:
        _redis = redis.from_url(settings.REDIS_URL, decode_responses=True)
    return _redis


async def close_redis() -> None:
    global _redis
    if _redis is not None:
        try:
            await _redis.close()
        except Exception:  # noqa: BLE001
            pass
        _redis = None


def _key(token: str) -> str:
    return f"{KEY_PREFIX}{token}"


async def issue_refresh_token(user_id: UUID) -> tuple[str, int]:
    """Сгенерировать refresh-токен и сохранить в Redis с TTL.

    Возвращает (token, expires_in_seconds).
    """
    token = secrets.token_urlsafe(32)  # 256 бит энтропии
    ttl_seconds = settings.REFRESH_EXPIRE_DAYS * 24 * 60 * 60
    r = get_redis()
    await r.set(_key(token), str(user_id), ex=ttl_seconds)
    return token, ttl_seconds


async def consume_refresh_token(token: str) -> UUID | None:
    """Проверить refresh-токен, вернуть user_id или None если невалиден.

    Текущая стратегия: НЕ-ротейтная — токен остаётся валидным до явного logout
    или истечения TTL. На каждый /refresh access-токен выдаётся новый,
    refresh-токен переиспользуется.
    """
    r = get_redis()
    raw = await r.get(_key(token))
    if raw is None:
        return None
    try:
        return UUID(raw)
    except ValueError:
        log.warning("[refresh] corrupted entry for token %s", token[:8])
        await r.delete(_key(token))
        return None


async def revoke_refresh_token(token: str) -> bool:
    """Удалить refresh-токен (logout). True если что-то было удалено."""
    r = get_redis()
    deleted = await r.delete(_key(token))
    return bool(deleted)
