"""Бизнес-логика задач: переходы по workflow, выбор начального статуса."""
from uuid import UUID

from fastapi import HTTPException, status as http_status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Status, Transition


async def get_initial_status_id(db: AsyncSession, group_id: UUID) -> UUID | None:
    """Возвращает id статуса с is_initial=True, либо первый по order, либо None."""
    result = await db.execute(
        select(Status)
        .where(Status.group_id == group_id, Status.is_initial.is_(True))
        .limit(1)
    )
    s = result.scalar_one_or_none()
    if s is not None:
        return s.id
    # Fallback: первый по order
    result = await db.execute(
        select(Status).where(Status.group_id == group_id).order_by(Status.order).limit(1)
    )
    s = result.scalar_one_or_none()
    return s.id if s else None


async def assert_transition_allowed(
    db: AsyncSession,
    group_id: UUID,
    from_status_id: UUID | None,
    to_status_id: UUID,
) -> None:
    """Проверяет что переход допустим в workflow группы.

    Правила:
    - Если from is None (статус не задан) — разрешён переход в любой статус группы,
      это считается «начальным присвоением».
    - Если from == to — no-op, тоже разрешено (идемпотентность).
    - Иначе — должен существовать Transition(from, to) в группе.
    """
    # Целевой статус должен принадлежать группе
    target = await db.get(Status, to_status_id)
    if target is None or target.group_id != group_id:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Target status does not belong to this group",
        )

    if from_status_id is None or from_status_id == to_status_id:
        return

    result = await db.execute(
        select(Transition).where(
            Transition.group_id == group_id,
            Transition.from_status_id == from_status_id,
            Transition.to_status_id == to_status_id,
        )
    )
    if result.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=(
                "Transition from current status to target status is not allowed "
                "by this group's workflow"
            ),
        )
