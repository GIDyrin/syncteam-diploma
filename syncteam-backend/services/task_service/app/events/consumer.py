"""Consumer для task_service.

Подписывается на topic exchange `syncteam.events` (только нужные ключи)
и реагирует на `group.created` — автоматически создаёт дефолтный workflow
для новой группы. Это снимает необходимость явно дёргать POST /workflows/{id}/init
после создания группы.

Связь с user_service остаётся слабой: если RabbitMQ упал — group.created
не дойдёт, и workflow надо будет инициализировать вручную через /init
(он идемпотентный).
"""
import asyncio
import json
import logging
from uuid import UUID

import aio_pika

from app.config import settings
from app.database import AsyncSessionLocal
from app.services.workflow import init_default_workflow
from app.storage.cache import invalidate_group


log = logging.getLogger(__name__)

EXCHANGE_NAME = "syncteam.events"
QUEUE_NAME = "task_service.group_events"
ROUTING_KEYS = ["group.created", "group.ownership_transferred", "group.member_added"]

_consumer_task: asyncio.Task | None = None
_connection: aio_pika.abc.AbstractRobustConnection | None = None


async def _handle_group_created(payload: dict) -> None:
    data = payload.get("data") or {}
    group_id_str = data.get("group_id")
    if not group_id_str:
        log.warning("[task/consumer] group.created without group_id: %s", data)
        return
    try:
        group_id = UUID(group_id_str)
    except ValueError:
        log.warning("[task/consumer] bad group_id: %s", group_id_str)
        return

    async with AsyncSessionLocal() as db:
        statuses, transitions = await init_default_workflow(db, group_id)
        log.info(
            "[task/consumer] auto-init workflow for group %s: %d statuses, %d transitions",
            group_id, len(statuses), len(transitions),
        )


async def _handle_invalidate_group_cache(payload: dict) -> None:
    """Дропает кэш membership/role для группы при изменениях.

    Это ускоряет согласованность состояния между сервисами:
    после смены ownership task_service не ждёт TTL кэша, а сразу видит
    новое состояние.
    """
    data = payload.get("data") or {}
    group_id_str = data.get("group_id")
    if not group_id_str:
        return
    try:
        group_id = UUID(group_id_str)
    except ValueError:
        return
    deleted = await invalidate_group(group_id)
    log.info(
        "[task/consumer] invalidated group cache for %s on event %s: %d keys",
        group_id, payload.get("event"), deleted,
    )


HANDLERS = {
    "group.created": _handle_group_created,
    "group.ownership_transferred": _handle_invalidate_group_cache,
    "group.member_added": _handle_invalidate_group_cache,
}


async def _on_message(message: aio_pika.abc.AbstractIncomingMessage) -> None:
    async with message.process(requeue=False):
        try:
            payload = json.loads(message.body.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            log.warning("[task/consumer] bad payload (%s): %s", exc, message.body[:120])
            return

        event = payload.get("event") or message.routing_key
        handler = HANDLERS.get(event)
        if handler is None:
            return  # не наше событие, тихо пропускаем

        try:
            await handler(payload)
        except Exception as exc:  # noqa: BLE001
            log.exception("[task/consumer] handler error for %s: %s", event, exc)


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
            for key in ROUTING_KEYS:
                await queue.bind(exchange, routing_key=key)

            log.info(
                "[task/consumer] listening on %s (keys=%s)",
                QUEUE_NAME, ROUTING_KEYS,
            )
            await queue.consume(_on_message)
            await asyncio.Future()
        except asyncio.CancelledError:
            log.info("[task/consumer] cancelled, shutting down")
            raise
        except Exception as exc:  # noqa: BLE001
            log.warning("[task/consumer] connection error: %s, retrying in 5s", exc)
            await asyncio.sleep(5)


async def start_consumer() -> None:
    global _consumer_task
    _consumer_task = asyncio.create_task(_consume_loop(), name="task-rmq-consumer")
    log.info("[task/consumer] background task started")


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
