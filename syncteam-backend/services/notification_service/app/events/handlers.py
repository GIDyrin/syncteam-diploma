"""Обработчики событий из RabbitMQ.

Каждый хэндлер получает payload (envelope с полями event/occurred_at/service/data)
и решает: положить ли in-app уведомление в Redis и/или послать email.
"""
import logging
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from app.config import settings
from app.email_sender.sender import render_template, send_email
from app.storage.notifications import store_notification


log = logging.getLogger(__name__)


# ===== helpers =====

async def _store(
    user_id: str,
    type_: str,
    title: str,
    body: str,
    data: dict[str, Any],
) -> None:
    notif = {
        "id": str(uuid4()),
        "user_id": user_id,
        "type": type_,
        "title": title,
        "body": body,
        "data": data,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "read": False,
    }
    await store_notification(user_id, notif)


def _data(payload: dict[str, Any]) -> dict[str, Any]:
    return payload.get("data") or {}


# ===== User Service events =====

async def handle_invitation_created(payload: dict[str, Any]) -> None:
    """Email приглашённому + in-app, если он уже зарегистрирован.

    Email уходит всегда (приглашённый может быть как новым юзером,
    так и существующим — для нового это единственный канал, для
    существующего — дублирующий, на случай если он не зашёл в приложение).

    In-app уведомление кладём только если `invitee_user_id` пришёл —
    user_service вычислил его лукапом email → users.id перед публикацией
    события.
    """
    data = _data(payload)
    email = data.get("email")
    if not email:
        log.warning("[handler] invitation.created without email: %s", data)
        return

    group_name = data.get("group_name", "группу")
    invited_by_name = data.get("invited_by_name") or "Один из участников"
    token = data.get("token", "")
    expires_at = data.get("expires_at", "")
    invitation_link = f"{settings.FRONTEND_BASE_URL}/api/v1/invitations/{token}"

    # ===== Email — всегда =====
    ctx = {
        "group_name": group_name,
        "invited_by_name": invited_by_name,
        "invitation_link": invitation_link,
        "expires_at": expires_at,
    }
    body_text = render_template("invitation.txt", **ctx)
    body_html = render_template("invitation.html", **ctx)

    await send_email(
        to=email,
        subject=f"Приглашение в группу «{group_name}» в SyncTeam",
        body_text=body_text,
        body_html=body_html,
    )

    # ===== In-app — только если юзер уже зарегистрирован =====
    invitee_user_id = data.get("invitee_user_id")
    if invitee_user_id:
        await _store(
            invitee_user_id, "invitation.created",
            title=f"Приглашение в группу «{group_name}»",
            body=f"{invited_by_name} приглашает вас вступить в группу.",
            # Дублируем data, добавляя token явно — нужен фронту для
            # построения ссылки на /invitations/{token}.
            data=data,
        )


async def handle_group_member_added(payload: dict[str, Any]) -> None:
    """In-app: новому участнику + owner-у группы."""
    data = _data(payload)
    user_id = data.get("user_id")
    owner_id = data.get("owner_id")
    group_name = data.get("group_name", "группу")
    member_label = data.get("user_name") or data.get("user_email") or "Новый участник"

    if user_id:
        await _store(
            user_id, "group.member_added",
            title=f"Вы вступили в группу «{group_name}»",
            body=f"Теперь вы участник группы «{group_name}».",
            data=data,
        )
    if owner_id and owner_id != user_id:
        await _store(
            owner_id, "group.member_added",
            title="Новый участник в группе",
            body=f"{member_label} вступил(а) в группу «{group_name}».",
            data=data,
        )


async def handle_group_created(payload: dict[str, Any]) -> None:
    """Логируем — основной consumer группы это task_service (auto-init workflow)."""
    data = _data(payload)
    log.info("[handler] group.created: %s (%s)", data.get("name"), data.get("group_id"))


# ===== Task Service events =====

async def handle_task_created(payload: dict[str, Any]) -> None:
    """In-app каждому ассайни (кроме самого автора)."""
    data = _data(payload)
    title = data.get("task_title", "Задача")
    assignee_ids = data.get("assignee_ids") or []
    actor_id = data.get("author_id")

    for uid in assignee_ids:
        if uid == actor_id:
            continue
        await _store(
            uid, "task.created",
            title=f"Новая задача: «{title}»",
            body=f"Вам назначена задача «{title}».",
            data=data,
        )


async def handle_task_status_changed(payload: dict[str, Any]) -> None:
    """In-app всем интересантам кроме самого actor-а."""
    data = _data(payload)
    task_title = data.get("task_title", "Задача")
    actor_id = data.get("actor_id")
    actor_name = data.get("actor_name")
    new_status = data.get("new_status_name") or "новый статус"
    old_status = data.get("old_status_name")

    interested = set(data.get("interested_user_ids") or [])
    if actor_id:
        interested.discard(actor_id)

    # Префикс с автором изменения — критично для длинных тредов, чтобы
    # из уведомления было сразу понятно, кто двинул задачу. Без имени
    # (если actor_name не дотянулся) даём нейтральную формулировку.
    actor_prefix = f"{actor_name}: " if actor_name else ""
    if old_status:
        body = f"{actor_prefix}{old_status} → {new_status}."
    else:
        body = f"{actor_prefix}новый статус — {new_status}."

    for uid in interested:
        await _store(
            uid, "task.status_changed",
            title=f"Изменён статус: «{task_title}»",
            body=body,
            data=data,
        )


async def handle_task_deleted(payload: dict[str, Any]) -> None:
    data = _data(payload)
    task_title = data.get("task_title", "Задача")
    actor_id = data.get("actor_id")
    interested = set(data.get("interested_user_ids") or [])
    if actor_id:
        interested.discard(actor_id)

    for uid in interested:
        await _store(
            uid, "task.deleted",
            title=f"Задача удалена: «{task_title}»",
            body=f"Задача «{task_title}» была удалена.",
            data=data,
        )


# ===== Calendar Service events =====

async def handle_event_created(payload: dict[str, Any]) -> None:
    """In-app каждому приглашённому, кроме создателя."""
    data = _data(payload)
    title = data.get("event_title", "Событие")
    creator_id = data.get("creator_id")
    invitee_ids = data.get("invitee_ids") or []
    start_time = data.get("start_time", "")
    location = data.get("location") or ""
    from_task = data.get("from_task")

    intro = "Создано событие на основе задачи" if from_task else "Вас пригласили на событие"
    body = f"{intro} «{title}» ({start_time})."
    if location:
        body += f" Место: {location}."

    for uid in invitee_ids:
        if uid == creator_id:
            continue
        await _store(
            uid, "event.invited",
            title=f"Приглашение на событие: «{title}»",
            body=body,
            data=data,
        )


async def handle_event_deleted(payload: dict[str, Any]) -> None:
    data = _data(payload)
    title = data.get("event_title", "Событие")
    actor_id = data.get("actor_id")
    interested = set(data.get("interested_user_ids") or [])
    if actor_id:
        interested.discard(actor_id)

    for uid in interested:
        await _store(
            uid, "event.deleted",
            title=f"Событие отменено: «{title}»",
            body=f"Событие «{title}» было отменено.",
            data=data,
        )


async def handle_event_rsvp_changed(payload: dict[str, Any]) -> None:
    """In-app организатору о смене RSVP. Самому отвечающему не шлём."""
    data = _data(payload)
    creator_id = data.get("creator_id")
    user_id = data.get("user_id")
    if not creator_id or creator_id == user_id:
        return

    title = data.get("event_title", "Событие")
    user_name = data.get("user_name")
    response = data.get("response_status", "?")
    response_label = {
        "accepted": "принял(а) приглашение",
        "declined": "отклонил(а) приглашение",
        "maybe": "ответил(а) «возможно»",
        "pending": "сбросил(а) ответ",
    }.get(response, f"изменил(а) ответ ({response})")

    # Имя респондента — сразу в начало body, иначе организатор видит
    # «Участник принял …» и не знает, кто именно. user_name прокинут
    # из calendar_service (best-effort: если не дотянулось, fallback
    # на нейтральное «Участник»).
    actor = user_name or "Участник"
    body = f"{actor} {response_label}."

    await _store(
        creator_id, "event.rsvp_changed",
        title=f"Ответ на приглашение: «{title}»",
        body=body,
        data=data,
    )


async def handle_group_ownership_transferred(payload: dict[str, Any]) -> None:
    """Уведомить старого и нового owner-а о смене владельца."""
    data = _data(payload)
    group_name = data.get("group_name", "группа")
    old_owner_id = data.get("old_owner_id")
    new_owner_id = data.get("new_owner_id")
    new_owner_name = data.get("new_owner_name", "новый владелец")

    if new_owner_id:
        await _store(
            new_owner_id, "group.ownership_transferred",
            title=f"Вы стали владельцем группы «{group_name}»",
            body=f"Теперь вы можете управлять группой «{group_name}» (приглашать, настраивать workflow, и т.д.).",
            data=data,
        )
    if old_owner_id:
        await _store(
            old_owner_id, "group.ownership_transferred",
            title=f"Передано владение группой «{group_name}»",
            body=f"Новый владелец группы «{group_name}» — {new_owner_name}.",
            data=data,
        )


# ===== dispatch table =====

HANDLERS = {
    # User Service
    "group.created": handle_group_created,
    "group.member_added": handle_group_member_added,
    "group.ownership_transferred": handle_group_ownership_transferred,
    "invitation.created": handle_invitation_created,
    # Task Service
    "task.created": handle_task_created,
    "task.status_changed": handle_task_status_changed,
    "task.deleted": handle_task_deleted,
    # Calendar Service
    "event.created": handle_event_created,
    "event.deleted": handle_event_deleted,
    "event.rsvp_changed": handle_event_rsvp_changed,
}
