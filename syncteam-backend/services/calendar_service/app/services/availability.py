"""Проверка доступности пользователей по конкретному временному окну.

Алгоритм пересечения интервалов: два события `[a_start, a_end)` и `[b_start, b_end)`
пересекаются `a_start < b_end ∧ b_start < a_end`.

Семантика занятости (оптимистичная блокировка):
- Юзер занят, если он creator_id события ИЛИ у него EventInvitation
  со статусом `accepted`.
- Статусы `pending`, `declined`, `maybe` НЕ считаются занятостью.

"""
from datetime import datetime
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Event, EventInvitation, RsvpStatus
from app.schemas import EventConflict, UserAvailability


async def find_conflicts_for_user(
    db: AsyncSession,
    user_id: UUID,
    from_time: datetime,
    to_time: datetime,
    exclude_event_id: UUID | None = None,
) -> list[Event]:
    """Все события, в которых юзер УЖЕ занят и которые пересекаются с [from_time, to_time)."""
    query = (
        select(Event)
        .join(EventInvitation, EventInvitation.event_id == Event.id, isouter=True)
        .where(
            # Юзер либо организатор, либо принял приглашение (accepted)
            or_(
                Event.creator_id == user_id,
                (EventInvitation.user_id == user_id)
                & (EventInvitation.response_status == RsvpStatus.accepted),
            ),
            # Пересечение интервалов
            Event.start_time < to_time,
            Event.end_time > from_time,
        )
        .distinct()
    )
    if exclude_event_id is not None:
        query = query.where(Event.id != exclude_event_id)

    result = await db.execute(query)
    return list(result.scalars().unique().all())


async def check_availability(
    db: AsyncSession,
    user_ids: list[UUID],
    from_time: datetime,
    to_time: datetime,
    exclude_event_id: UUID | None = None,
) -> list[UserAvailability]:
    """Возвращает по каждому юзеру: свободен или нет + список конфликтов."""
    out: list[UserAvailability] = []
    for uid in user_ids:
        conflicts = await find_conflicts_for_user(
            db, uid, from_time, to_time, exclude_event_id=exclude_event_id
        )
        out.append(UserAvailability(
            user_id=uid,
            is_available=len(conflicts) == 0,
            conflicts=[
                EventConflict(
                    event_id=c.id,
                    title=c.title,
                    start_time=c.start_time,
                    end_time=c.end_time,
                )
                for c in conflicts
            ],
        ))
    return out
