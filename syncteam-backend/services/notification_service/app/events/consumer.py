"""Подписчик на syncteam.events.

Подключается к RabbitMQ, объявляет durable-очередь `notification.events`
с биндингом `#` (все ключи) и читает сообщения. Внутри одной incoming-message
вызывает соответствующий handler из HANDLERS.

aio_pika.connect_robust сам ретраит обрывы соединения. Внешний `while True`
цикл нужен только для случая, когда самое первое соединение не удалось
(например, RabbitMQ ещё не успел подняться к моменту старта сервиса).
"""
import asyncio
import json
import logging

import aio_pika

from app.config import settings
from app.events.handlers import HANDLERS


log = logging.getLogger(__name__)

EXCHANGE_NAME = "syncteam.events"
QUEUE_NAME = "notification.events"

_consumer_task: asyncio.Task | None = None
_connection: aio_pika.abc.AbstractRobustConnection | None = None


async def _on_message(message: aio_pika.abc.AbstractIncomingMessage) -> None:
    async with message.process(requeue=False):
        try:
            payload = json.loads(message.body.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            log.warning("[consumer] bad payload (%s): %s", exc, message.body[:120])
            return

        event = payload.get("event") or message.routing_key
        handler = HANDLERS.get(event)
        if handler is None:
            log.debug("[consumer] no handler for %s — skipped", event)
            return

        try:
            await handler(payload)
        except Exception as exc:  # noqa: BLE001
            log.exception("[consumer] handler error for %s: %s", event, exc)


async def _consume_loop() -> None:
    global _connection
    while True:
        try:
            _connection = await aio_pika.connect_robust(settings.RABBITMQ_URL)
            channel = await _connection.channel()
            await channel.set_qos(prefetch_count=10)

            exchange = await channel.declare_exchange(
                EXCHANGE_NAME,
                aio_pika.ExchangeType.TOPIC,
                durable=True,
            )
            queue = await channel.declare_queue(QUEUE_NAME, durable=True)
            await queue.bind(exchange, routing_key="#")

            log.info(
                "[consumer] listening on %s (exchange=%s, key=#)",
                QUEUE_NAME, EXCHANGE_NAME,
            )
            await queue.consume(_on_message)

            # Держим таску живой пока соединение живо.
            # connect_robust сам переподключается на обрывах.
            await asyncio.Future()
        except asyncio.CancelledError:
            log.info("[consumer] cancelled, shutting down")
            raise
        except Exception as exc:  # noqa: BLE001
            log.warning("[consumer] connection error: %s, retrying in 5s", exc)
            await asyncio.sleep(5)


async def start_consumer() -> None:
    """Запускает фоновую задачу-подписчика. Вызывается из FastAPI lifespan."""
    global _consumer_task
    _consumer_task = asyncio.create_task(_consume_loop(), name="rmq-consumer")
    log.info("[consumer] background task started")


async def stop_consumer() -> None:
    global _consumer_task, _connection
    if _consumer_task is not None:
        _consumer_task.cancel()
        try:
            await _consumer_task
        except (asyncio.CancelledError, Exception):  # noqa: BLE001
            pass
        _consumer_task = None
    if _connection is not None:
        try:
            await _connection.close()
        except Exception:  # noqa: BLE001
            pass
        _connection = None
