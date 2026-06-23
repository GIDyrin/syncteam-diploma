"""RabbitMQ publisher (best-effort).

Открываем robust-connection на старте сервиса, держим один канал и exchange.
Публикация не падает при ошибках RMQ — пишем warning в лог, не ломаем основной запрос.

Routing keys из этого сервиса:
- event.created
- event.updated
- event.deleted
- event.invitation_created
- event.rsvp_changed
"""
import json
import logging
from datetime import datetime, timezone
from typing import Any

import aio_pika

from app.config import settings


log = logging.getLogger(__name__)

EXCHANGE_NAME = "syncteam.events"

_connection: aio_pika.abc.AbstractRobustConnection | None = None
_channel: aio_pika.abc.AbstractRobustChannel | None = None
_exchange: aio_pika.abc.AbstractExchange | None = None


async def init_publisher() -> None:
    """Подключение к RMQ + объявление exchange. Best-effort."""
    global _connection, _channel, _exchange
    try:
        _connection = await aio_pika.connect_robust(settings.RABBITMQ_URL)
        _channel = await _connection.channel()
        _exchange = await _channel.declare_exchange(
            EXCHANGE_NAME,
            aio_pika.ExchangeType.TOPIC,
            durable=True,
        )
        log.info("[%s] RabbitMQ publisher initialized (exchange=%s)",
                 settings.SERVICE_NAME, EXCHANGE_NAME)
    except Exception as exc:  # noqa: BLE001
        log.warning("[%s] Failed to init RabbitMQ publisher: %s",
                    settings.SERVICE_NAME, exc)


async def close_publisher() -> None:
    global _connection
    if _connection is not None:
        try:
            await _connection.close()
        except Exception:  # noqa: BLE001
            pass


async def publish_event(routing_key: str, data: dict[str, Any]) -> None:
    """Публикация события. Никогда не бросает — только логирует."""
    if _exchange is None:
        log.warning("[publish] %s skipped: exchange not initialized", routing_key)
        return
    try:
        envelope = {
            "event": routing_key,
            "occurred_at": datetime.now(timezone.utc).isoformat(),
            "service": settings.SERVICE_NAME,
            "data": data,
        }
        body = json.dumps(envelope, default=str).encode("utf-8")
        message = aio_pika.Message(
            body=body,
            content_type="application/json",
            delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
        )
        await _exchange.publish(message, routing_key=routing_key)
        log.info("[publish] %s ok (%d bytes)", routing_key, len(body))
    except Exception as exc:  # noqa: BLE001
        log.warning("[publish] %s failed: %s", routing_key, exc)
