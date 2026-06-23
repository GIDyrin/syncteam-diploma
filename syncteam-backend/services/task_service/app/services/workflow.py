"""Логика workflow: дефолтный набор статусов и переходов."""
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Status, Transition


DEFAULT_STATUSES = [
    {"name": "К выполнению", "order": 0, "color": "#9CA3AF", "is_initial": True,  "is_terminal": False},
    {"name": "В работе",     "order": 1, "color": "#3B82F6", "is_initial": False, "is_terminal": False},
    {"name": "На проверке",  "order": 2, "color": "#F59E0B", "is_initial": False, "is_terminal": False},
    {"name": "Готово",       "order": 3, "color": "#10B981", "is_initial": False, "is_terminal": True},
]

DEFAULT_TRANSITIONS = [
    ("К выполнению", "В работе"),
    ("В работе",     "На проверке"),
    ("На проверке",  "Готово"),
    ("На проверке",  "В работе"),  # откат на доработку
]


async def workflow_exists(db: AsyncSession, group_id: UUID) -> bool:
    result = await db.execute(
        select(Status).where(Status.group_id == group_id).limit(1)
    )
    return result.scalar_one_or_none() is not None


async def init_default_workflow(db: AsyncSession, group_id: UUID) -> tuple[list[Status], list[Transition]]:
    """Создаёт дефолтный workflow для группы. Идемпотентно: не делает ничего, если уже есть."""
    if await workflow_exists(db, group_id):
        # Возвращаем что есть
        statuses = (await db.execute(
            select(Status).where(Status.group_id == group_id).order_by(Status.order)
        )).scalars().all()
        transitions = (await db.execute(
            select(Transition).where(Transition.group_id == group_id)
        )).scalars().all()
        return list(statuses), list(transitions)

    # Создаём статусы
    statuses_by_name: dict[str, Status] = {}
    for spec in DEFAULT_STATUSES:
        s = Status(group_id=group_id, **spec)
        db.add(s)
        statuses_by_name[spec["name"]] = s
    await db.flush()  # чтобы получить id-шники

    # Создаём переходы
    transitions = []
    for from_name, to_name in DEFAULT_TRANSITIONS:
        t = Transition(
            group_id=group_id,
            from_status_id=statuses_by_name[from_name].id,
            to_status_id=statuses_by_name[to_name].id,
        )
        db.add(t)
        transitions.append(t)

    await db.commit()
    for s in statuses_by_name.values():
        await db.refresh(s)
    for t in transitions:
        await db.refresh(t)

    return list(statuses_by_name.values()), transitions
