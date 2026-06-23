"""Хранение in-app уведомлений в Redis.

Структура: один LIST на пользователя — `notif:user:{user_id}`.
Каждый элемент — JSON-сериализованный dict уведомления.
LPUSH добавляет новые в начало; LTRIM удерживает не более MAX_NOTIFICATIONS.

Это намеренно простая модель для MVP: нет индексов, нет персистентности
кроме AOF в самом Redis. На большом масштабе мы бы переехали в PostgreSQL,
но для замкнутой группы из 5–30 человек ёмкости с лихвой хватает.
"""
import json
import logging
from typing import Any

import redis.asyncio as redis

from app.config import settings


log = logging.getLogger(__name__)

KEY_PREFIX = "notif:user:"
STREAM_PREFIX = "notif:stream:"  # Redis Pub/Sub channel для SSE
MAX_NOTIFICATIONS = 200  # на пользователя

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


def _key(user_id: str) -> str:
    return f"{KEY_PREFIX}{user_id}"


def stream_channel(user_id: str) -> str:
    """Канал Redis Pub/Sub для конкретного юзера. Используется SSE-стримом."""
    return f"{STREAM_PREFIX}{user_id}"


async def store_notification(user_id: str, notification: dict[str, Any]) -> None:
    """LPUSH + LTRIM — последние MAX_NOTIFICATIONS уведомлений.

    После сохранения публикует событие в Redis Pub/Sub на канал
    `notif:stream:{user_id}` — это даёт push в SSE-стрим клиенту.
    """
    r = get_redis()
    payload = json.dumps(notification, default=str)
    try:
        await r.lpush(_key(user_id), payload)
        await r.ltrim(_key(user_id), 0, MAX_NOTIFICATIONS - 1)
    except Exception as exc:  # noqa: BLE001
        log.warning("[storage] failed to store for %s: %s", user_id, exc)
        return

    # Push в SSE-канал — best-effort, ошибки не критичны
    try:
        await r.publish(stream_channel(user_id), payload)
    except Exception as exc:  # noqa: BLE001
        log.warning("[storage] pubsub publish failed for %s: %s", user_id, exc)


async def list_notifications(
    user_id: str, limit: int = 50, only_unread: bool = False
) -> list[dict[str, Any]]:
    r = get_redis()
    try:
        items = await r.lrange(_key(user_id), 0, limit * 2)  # запас на фильтрацию
    except Exception as exc:  # noqa: BLE001
        log.warning("[storage] failed to list for %s: %s", user_id, exc)
        return []

    parsed: list[dict[str, Any]] = []
    for raw in items:
        try:
            n = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if only_unread and n.get("read"):
            continue
        parsed.append(n)
        if len(parsed) >= limit:
            break
    return parsed


async def mark_read(user_id: str, notification_id: str) -> bool:
    """Найти по id, проставить read=True, переписать на месте.

    Возвращает True, если уведомление найдено (включая случай когда оно уже было прочитано).
    """
    r = get_redis()
    items = await r.lrange(_key(user_id), 0, -1)
    for idx, raw in enumerate(items):
        try:
            n = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if n.get("id") == notification_id:
            if n.get("read"):
                return True
            n["read"] = True
            await r.lset(_key(user_id), idx, json.dumps(n, default=str))
            return True
    return False


async def mark_all_read(user_id: str) -> int:
    r = get_redis()
    items = await r.lrange(_key(user_id), 0, -1)
    count = 0
    for idx, raw in enumerate(items):
        try:
            n = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if not n.get("read"):
            n["read"] = True
            await r.lset(_key(user_id), idx, json.dumps(n, default=str))
            count += 1
    return count


async def delete_notification(user_id: str, notification_id: str) -> bool:
    r = get_redis()
    items = await r.lrange(_key(user_id), 0, -1)
    for raw in items:
        try:
            n = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if n.get("id") == notification_id:
            await r.lrem(_key(user_id), 1, raw)
            return True
    return False


async def count_unread(user_id: str) -> int:
    items = await list_notifications(user_id, limit=MAX_NOTIFICATIONS, only_unread=True)
    return len(items)
