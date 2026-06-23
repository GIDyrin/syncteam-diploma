"""События календаря."""
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.deps import (
    _bearer_from,
    fetch_group,
    fetch_group_members,
    fetch_task,
    get_current_user_id,
)
from app.events.publisher import publish_event
from app.models import Event, EventInvitation
from app.schemas import (
    AvailabilitySlot,
    EventCreate,
    EventFromTask,
    EventOut,
    EventUpdate,
    RsvpUpdate,
)
from app.services.availability import check_availability


router = APIRouter(prefix="/events", tags=["events"])


@router.get("/ping")
async def ping() -> dict:
    return {"pong": True, "service": "calendar_service"}


async def _load_event_or_404(db: AsyncSession, event_id: UUID) -> Event:
    """Загрузить event с явным selectinload(invitations).

    Использовать вместо db.get() везде, где нужно потом обращаться к event.invitations.
    db.get() возвращает объект из identity map без нового SELECT, и selectin
    в lazy-режиме не активируется → доступ к invitations падает с MissingGreenlet.
    """
    stmt = (
        select(Event)
        .where(Event.id == event_id)
        .options(selectinload(Event.invitations))
    )
    result = await db.execute(stmt)
    event = result.scalar_one_or_none()
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    return event


# ===== ВАЖНО: статические роуты определены ДО /{event_id}, иначе FastAPI
# попытается распарсить "availability" как UUID и упадёт. =====

@router.get(
    "/availability",
    response_model=AvailabilitySlot,
    summary="Проверить доступность участников в окне времени",
)
async def availability(
    request: Request,
    group_id: UUID = Query(...),
    user_ids: list[UUID] = Query(..., description="Список user_id для проверки"),
    from_time: datetime = Query(..., alias="from"),
    to_time: datetime = Query(..., alias="to"),
    exclude_event_id: UUID | None = Query(default=None),
    _user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> AvailabilitySlot:
    if to_time <= from_time:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="`to` must be after `from`",
        )
    await fetch_group(group_id, _bearer_from(request))
    users = await check_availability(db, user_ids, from_time, to_time, exclude_event_id)
    return AvailabilitySlot(from_time=from_time, to_time=to_time, users=users)


@router.post(
    "/from-task",
    response_model=EventOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать событие на основе задачи (прецедент A8)",
)
async def create_event_from_task(
    payload: EventFromTask,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Event:
    # Тянем задачу из Task Service с пробросом JWT — он сам проверит доступ
    task = await fetch_task(payload.task_id, _bearer_from(request))

    group_id = UUID(task["group_id"])
    await fetch_group(group_id, _bearer_from(request))

    end_time = payload.end_time or (payload.start_time + timedelta(hours=1))
    if end_time <= payload.start_time:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="end_time must be after start_time",
        )

    if payload.invitee_ids is None:
        invitee_ids = [UUID(uid) for uid in (task.get("assignee_ids") or [])]
    else:
        invitee_ids = list(payload.invitee_ids)

    invitee_set = set(invitee_ids) - {user_id}

    event = Event(
        title=task["title"],
        description=task.get("description"),
        location=payload.location,
        start_time=payload.start_time,
        end_time=end_time,
        group_id=group_id,
        creator_id=user_id,
        task_id=payload.task_id,
    )
    db.add(event)
    await db.flush()

    for uid in invitee_set:
        db.add(EventInvitation(event_id=event.id, user_id=uid))

    await db.commit()
    event = await _load_event_or_404(db, event.id)

    await publish_event("event.created", {
        "event_id": str(event.id),
        "event_title": event.title,
        "group_id": str(event.group_id),
        "creator_id": str(event.creator_id),
        "start_time": event.start_time.isoformat(),
        "end_time": event.end_time.isoformat(),
        "location": event.location,
        "invitee_ids": [str(inv.user_id) for inv in event.invitations],
        "task_id": str(event.task_id) if event.task_id else None,
        "from_task": True,
    })
    return event


# ===== CRUD =====

@router.post(
    "",
    response_model=EventOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать событие (любой участник группы)",
)
async def create_event(
    payload: EventCreate,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Event:
    await fetch_group(payload.group_id, _bearer_from(request))

    if payload.invitee_ids:
        members = await fetch_group_members(payload.group_id, _bearer_from(request))
        member_ids = {UUID(m["user"]["id"]) for m in members}
        bad = [uid for uid in payload.invitee_ids if uid not in member_ids]
        if bad:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Some invitees are not group members: {bad}",
            )

    event = Event(
        title=payload.title,
        description=payload.description,
        location=payload.location,
        start_time=payload.start_time,
        end_time=payload.end_time,
        group_id=payload.group_id,
        creator_id=user_id,
    )
    db.add(event)
    await db.flush()

    invitee_set = set(payload.invitee_ids) - {user_id}
    for uid in invitee_set:
        db.add(EventInvitation(event_id=event.id, user_id=uid))

    await db.commit()
    event = await _load_event_or_404(db, event.id)

    await publish_event("event.created", {
        "event_id": str(event.id),
        "event_title": event.title,
        "group_id": str(event.group_id),
        "creator_id": str(event.creator_id),
        "start_time": event.start_time.isoformat(),
        "end_time": event.end_time.isoformat(),
        "location": event.location,
        "invitee_ids": [str(inv.user_id) for inv in event.invitations],
        "task_id": str(event.task_id) if event.task_id else None,
    })
    return event


@router.get(
    "",
    response_model=list[EventOut],
    summary="События группы за период",
)
async def list_events(
    request: Request,
    group_id: UUID = Query(..., description="Обязательный фильтр по группе"),
    from_time: datetime | None = Query(default=None, alias="from"),
    to_time: datetime | None = Query(default=None, alias="to"),
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[Event]:
    await fetch_group(group_id, _bearer_from(request))

    query = (
        select(Event)
        .where(Event.group_id == group_id)
        .options(selectinload(Event.invitations))
    )
    if from_time is not None:
        query = query.where(Event.end_time > from_time)
    if to_time is not None:
        query = query.where(Event.start_time < to_time)
    query = query.order_by(Event.start_time)

    result = await db.execute(query)
    return list(result.scalars().unique().all())


@router.get("/{event_id}", response_model=EventOut)
async def get_event(
    event_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Event:
    event = await _load_event_or_404(db, event_id)
    is_invited = any(inv.user_id == user_id for inv in event.invitations)
    if event.creator_id != user_id and not is_invited:
        await fetch_group(event.group_id, _bearer_from(request))
    return event


@router.patch(
    "/{event_id}",
    response_model=EventOut,
    summary="Изменить событие (только создатель или owner группы)",
)
async def update_event(
    event_id: UUID,
    payload: EventUpdate,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Event:
    event = await _load_event_or_404(db, event_id)
    group = await fetch_group(event.group_id, _bearer_from(request))

    is_creator = event.creator_id == user_id
    is_owner = str(group["owner_id"]) == str(user_id)
    if not (is_creator or is_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only event creator or group owner can modify",
        )

    data = payload.model_dump(exclude_unset=True)
    new_start = data.get("start_time", event.start_time)
    new_end = data.get("end_time", event.end_time)
    if new_end <= new_start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="end_time must be after start_time",
        )

    for field, value in data.items():
        setattr(event, field, value)

    await db.commit()
    event = await _load_event_or_404(db, event.id)

    await publish_event("event.updated", {
        "event_id": str(event.id),
        "event_title": event.title,
        "group_id": str(event.group_id),
        "actor_id": str(user_id),
        "start_time": event.start_time.isoformat(),
        "end_time": event.end_time.isoformat(),
        "interested_user_ids": list({
            str(event.creator_id),
            *(str(inv.user_id) for inv in event.invitations),
        }),
    })
    return event


@router.delete(
    "/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить событие (создатель или owner)",
)
async def delete_event(
    event_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    event = await _load_event_or_404(db, event_id)
    group = await fetch_group(event.group_id, _bearer_from(request))

    is_creator = event.creator_id == user_id
    is_owner = str(group["owner_id"]) == str(user_id)
    if not (is_creator or is_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only event creator or group owner can delete",
        )

    interested = [str(inv.user_id) for inv in event.invitations]
    title = event.title
    group_id = str(event.group_id)
    await db.delete(event)
    await db.commit()

    await publish_event("event.deleted", {
        "event_id": str(event_id),
        "event_title": title,
        "group_id": group_id,
        "actor_id": str(user_id),
        "interested_user_ids": interested,
    })


# ===== RSVP (U7) =====

@router.post(
    "/{event_id}/rsvp",
    response_model=EventOut,
    summary="Принять/отклонить приглашение на событие (U7)",
)
async def rsvp(
    event_id: UUID,
    payload: RsvpUpdate,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Event:
    event = await _load_event_or_404(db, event_id)

    invitation = next(
        (inv for inv in event.invitations if inv.user_id == user_id),
        None,
    )
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="You are not invited to this event",
        )

    invitation.response_status = payload.response_status
    invitation.responded_at = datetime.now(timezone.utc)
    await db.commit()

    # Имя пользователя нужно нотификейшен-сервису, чтобы текст
    # уведомления для creator-а был информативным («Иван принял …»
    # вместо «Участник принял …»). Берём из user_service одним запросом
    # к group/members — он уже кэшируется через fetch_group_cache на стороне
    # того же сервиса (read-through Redis), поэтому стоимость минимальна.
    # Если по какой-то причине достать не удалось — публикуем без имени:
    # хэндлер в notification_service спокойно работает с дефолтом.
    user_name: str | None = None
    try:
        members = await fetch_group_members(event.group_id, _bearer_from(request))
        for m in members:
            user = m.get("user") or {}
            if str(user.get("id")) == str(user_id):
                user_name = user.get("name") or user.get("login")
                break
    except Exception:
        # Не валим RSVP-операцию из-за проблем cross-service запроса
        # (он сделан best-effort — данные в БД уже закоммичены).
        pass

    await publish_event("event.rsvp_changed", {
        "event_id": str(event.id),
        "event_title": event.title,
        "group_id": str(event.group_id),
        "user_id": str(user_id),
        "user_name": user_name,
        "creator_id": str(event.creator_id),
        "response_status": payload.response_status.value,
    })

    return await _load_event_or_404(db, event.id)
