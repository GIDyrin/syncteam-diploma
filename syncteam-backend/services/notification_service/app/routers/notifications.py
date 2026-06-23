"""Notifications REST API + SSE stream.

Все ручки кроме /ping требуют JWT (тот же общий секрет, что у user_service).
Уведомления хранятся в Redis по ключу notif:user:{user_id} (LIST).
SSE-стрим использует Redis Pub/Sub (notif:stream:{user_id}) для real-time push.
"""
import asyncio
import json
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sse_starlette.sse import EventSourceResponse

from app.deps import get_current_user_id
from app.schemas import NotificationOut, UnreadCount
from app.storage.notifications import (
    count_unread,
    delete_notification,
    get_redis,
    list_notifications,
    mark_all_read,
    mark_read,
    stream_channel,
)


log = logging.getLogger(__name__)

router = APIRouter(prefix="/notifications", tags=["notifications"])

# Heartbeat: в SSE раз в N секунд нужно слать что-то (комментарий или event),
# иначе прокси/firewall'ы прибьют простаивающее соединение.
SSE_HEARTBEAT_S = 25


@router.get("/ping", summary="Liveness probe (без auth)")
async def ping() -> dict:
    return {"pong": True, "service": "notification_service"}


@router.get(
    "",
    response_model=list[NotificationOut],
    summary="Мои уведомления (последние сначала)",
)
async def list_my_notifications(
    only_unread: bool = Query(default=False, description="Только непрочитанные"),
    limit: int = Query(default=50, ge=1, le=200),
    user_id: UUID = Depends(get_current_user_id),
) -> list[dict]:
    return await list_notifications(
        str(user_id), limit=limit, only_unread=only_unread
    )


@router.get(
    "/unread-count",
    response_model=UnreadCount,
    summary="Сколько у меня непрочитанных",
)
async def unread_count(user_id: UUID = Depends(get_current_user_id)) -> dict:
    return {"unread": await count_unread(str(user_id))}


@router.get(
    "/stream",
    summary="SSE-стрим для real-time уведомлений",
    description=(
        "Server-Sent Events. Соединение держится открытым, при появлении нового "
        "уведомления в Redis Pub/Sub шлём `data: {...}` в формате JSON. "
        "На фронте требует @microsoft/fetch-event-source (нативный EventSource "
        "не умеет передавать Authorization-заголовок). "
        "Каждые ~25 секунд шлётся heartbeat-комментарий чтобы соединение не закрывалось."
    ),
)
async def stream(
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
) -> EventSourceResponse:
    return EventSourceResponse(
        _event_generator(request, str(user_id)),
        ping=SSE_HEARTBEAT_S,
    )


async def _event_generator(request: Request, user_id: str):
    """Async-генератор SSE-событий для одного юзера.

    Подписка живёт до:
    - дисконнекта клиента (request.is_disconnected())
    - ошибки в Redis (тогда лог + завершение, клиент сам переподключится)

    `await pubsub.unsubscribe()` и `await pubsub.aclose()` гарантируют возврат
    Redis-соединения в пул.
    """
    r = get_redis()
    pubsub = r.pubsub()
    channel = stream_channel(user_id)
    try:
        await pubsub.subscribe(channel)
        log.info("[sse] connected user=%s channel=%s", user_id, channel)

        # Сразу отправим текущее количество непрочитанных как «hello»-событие
        unread = await count_unread(user_id)
        yield {
            "event": "unread_count",
            "data": json.dumps({"unread": unread}),
        }

        # Основной цикл: ждём сообщений из Pub/Sub с таймаутом, чтобы периодически
        # проверять disconnect клиента
        while True:
            if await request.is_disconnected():
                log.info("[sse] client disconnected user=%s", user_id)
                break

            # get_message с таймаутом блокирует до сообщения или таймаута
            message = await pubsub.get_message(
                ignore_subscribe_messages=True, timeout=1.0
            )
            if message is None:
                continue
            if message.get("type") != "message":
                continue

            data = message.get("data")
            if not data:
                continue

            yield {
                "event": "notification",
                "data": data if isinstance(data, str) else data.decode("utf-8"),
            }
    except asyncio.CancelledError:
        log.info("[sse] cancelled user=%s", user_id)
        raise
    except Exception as exc:  # noqa: BLE001
        log.warning("[sse] error user=%s: %s", user_id, exc)
    finally:
        try:
            await pubsub.unsubscribe(channel)
            await pubsub.aclose()
        except Exception:  # noqa: BLE001
            pass


@router.post(
    "/{notification_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Пометить уведомление прочитанным (идемпотентно)",
)
async def read_notification(
    notification_id: UUID,
    user_id: UUID = Depends(get_current_user_id),
) -> None:
    ok = await mark_read(str(user_id), str(notification_id))
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found",
        )


@router.post(
    "/read-all",
    response_model=UnreadCount,
    summary="Пометить все прочитанными — возвращает сколько было непрочитанных",
)
async def read_all(user_id: UUID = Depends(get_current_user_id)) -> dict:
    count = await mark_all_read(str(user_id))
    return {"unread": count}


@router.delete(
    "/{notification_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить уведомление",
)
async def delete_one(
    notification_id: UUID,
    user_id: UUID = Depends(get_current_user_id),
) -> None:
    ok = await delete_notification(str(user_id), str(notification_id))
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found",
        )
