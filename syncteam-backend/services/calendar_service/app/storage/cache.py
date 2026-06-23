"""Кэш cross-service запросов в Redis."""
import json
import logging
from typing import Any
from uuid import UUID

import redis.asyncio as redis

from app.config import settings


log = logging.getLogger(__name__)

KEY_PREFIX = "group_cache:"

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


def _key(group_id: UUID, user_id: UUID) -> str:
    return f"{KEY_PREFIX}{group_id}:{user_id}"


async def get_cached_group(group_id: UUID, user_id: UUID) -> dict[str, Any] | None:
    """Достаёт кэшированный group dict или None если кэша нет.

    Возвращает None также если TTL=0 (кэш отключён) или если Redis недоступен.
    """
    if settings.GROUP_CACHE_TTL_S <= 0:
        return None
    try:
        r = get_redis()
        raw = await r.get(_key(group_id, user_id))
        if raw is None:
            return None
        return json.loads(raw)
    except Exception as exc:  # noqa: BLE001
        log.warning("[cache] get failed for %s/%s: %s", group_id, user_id, exc)
        return None


async def set_cached_group(
    group_id: UUID, user_id: UUID, group_data: dict[str, Any]
) -> None:
    """Кэширует group dict с TTL. Best-effort — не падает при ошибке Redis."""
    if settings.GROUP_CACHE_TTL_S <= 0:
        return
    try:
        r = get_redis()
        await r.set(
            _key(group_id, user_id),
            json.dumps(group_data, default=str),
            ex=settings.GROUP_CACHE_TTL_S,
        )
    except Exception as exc:  # noqa: BLE001
        log.warning("[cache] set failed for %s/%s: %s", group_id, user_id, exc)


async def invalidate_group(group_id: UUID) -> int:
    """Удалить ВСЕ кэш-записи по группе (для всех user_id).

    Используется когда меняется состав группы или ownership.
    Возвращает количество удалённых ключей.
    """
    try:
        r = get_redis()
        # SCAN + DEL чтобы не блокировать Redis на больших pattern-удалениях
        deleted = 0
        async for key in r.scan_iter(match=f"{KEY_PREFIX}{group_id}:*"):
            await r.delete(key)
            deleted += 1
        return deleted
    except Exception as exc:  # noqa: BLE001
        log.warning("[cache] invalidate failed for %s: %s", group_id, exc)
        return 0
