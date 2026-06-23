"""CRUD задач, изменение статуса с валидацией по workflow, ассайнменты."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import (
    fetch_group,
    fetch_group_members,
    get_current_user_id,
    load_task_or_404,
    require_group_member,
    task_with_member_access,
    task_with_modifier_access,
    task_with_status_change_access,
    _bearer_from,
)
from app.events.publisher import publish_event
from app.models import Attachment, Comment, Status, Task, TaskAssignee, TaskTag
from app.models.task import TaskPriority
from app.schemas import StatusChange, TaskCreate, TaskOut, TaskUpdate
from app.services.tags import fetch_tags_for_group
from app.services.tasks import assert_transition_allowed, get_initial_status_id


router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.get("/ping")
async def ping() -> dict:
    return {"pong": True, "service": "task_service"}


# ===== Создание =====

@router.post(
    "",
    response_model=TaskOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать задачу (любой участник группы)",
)
async def create_task(
    payload: TaskCreate,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Task:
    # Доступ — должен быть участником группы
    await fetch_group(payload.group_id, _bearer_from(request))

    # Тэги — должны принадлежать той же группе
    await fetch_tags_for_group(db, payload.group_id, payload.tag_ids)

    # Стартовый статус
    if payload.status_id is not None:
        await assert_transition_allowed(db, payload.group_id, None, payload.status_id)
        initial_status_id: UUID | None = payload.status_id
    else:
        initial_status_id = await get_initial_status_id(db, payload.group_id)

    task = Task(
        group_id=payload.group_id,
        title=payload.title,
        description=payload.description,
        priority=payload.priority,
        deadline=payload.deadline,
        author_id=user_id,
        status_id=initial_status_id,
    )
    db.add(task)
    await db.flush()  # получаем task.id

    # Assignees
    for uid in set(payload.assignee_ids):
        db.add(TaskAssignee(task_id=task.id, user_id=uid))

    # Tags
    for tid in set(payload.tag_ids):
        db.add(TaskTag(task_id=task.id, tag_id=tid))

    await db.commit()

    # Перезагружаем для подтянутых relationships
    task = await _reload_task(db, task.id)
    await publish_event("task.created", {
        "task_id": str(task.id),
        "task_title": task.title,
        "group_id": str(task.group_id),
        "author_id": str(task.author_id),
        "assignee_ids": [str(a.user_id) for a in task.assignees],
        "priority": task.priority.value if task.priority else None,
        "deadline": task.deadline.isoformat() if task.deadline else None,
    })
    return task


# ===== Список =====

@router.get(
    "",
    response_model=list[TaskOut],
    summary="Список задач группы с фильтрами",
)
async def list_tasks(
    request: Request,
    group_id: UUID = Query(..., description="Обязательный фильтр по группе"),
    status_id: UUID | None = Query(default=None),
    author_id: UUID | None = Query(default=None),
    assignee_id: UUID | None = Query(default=None),
    tag_id: UUID | None = Query(default=None),
    priority: TaskPriority | None = Query(default=None),
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[Task]:
    # Доступ
    await fetch_group(group_id, _bearer_from(request))

    query = select(Task).where(Task.group_id == group_id)

    if status_id is not None:
        query = query.where(Task.status_id == status_id)
    if author_id is not None:
        query = query.where(Task.author_id == author_id)
    if priority is not None:
        query = query.where(Task.priority == priority)
    if assignee_id is not None:
        query = query.join(TaskAssignee, TaskAssignee.task_id == Task.id).where(
            TaskAssignee.user_id == assignee_id
        )
    if tag_id is not None:
        query = query.join(TaskTag, TaskTag.task_id == Task.id).where(
            TaskTag.tag_id == tag_id
        )

    query = query.order_by(Task.created_at.desc())
    result = await db.execute(query)
    # selectin/joined relationships подтянутся автоматически
    return list(result.scalars().unique().all())


# ===== Counters (один батч-запрос для всех задач группы) =====

@router.get(
    "/counters",
    summary="Счётчики комментариев и вложений по всем задачам группы",
    description=(
        "Возвращает мапу `{task_id: {comments_count, attachments_count}}`. "
        "Используется фронтом для отрисовки бейджей на карточках задач "
        "одним запросом вместо N+1. Считаем GROUP BY на индексированных "
        "task_id-колонках обеих таблиц — стоимость минимальна."
    ),
)
async def task_counters(
    group_id: UUID = Query(..., description="ID группы"),
    _group: dict = Depends(require_group_member),
    db: AsyncSession = Depends(get_db),
) -> dict[str, dict[str, int]]:
    # Два независимых SQL: COUNT(*) GROUP BY task_id для comments + attachments,
    # ограниченных задачами этой группы. JOIN tasks нужен чтобы не выдать
    # счётчики чужих задач (тех, которые в comments/attachments попали из
    # других групп — у нас структура такая, что comment.task_id всегда
    # ссылается на одну задачу, но фильтр по group_id обязателен для
    # авторизации).
    comments_q = (
        select(Comment.task_id, func.count(Comment.id))
        .join(Task, Task.id == Comment.task_id)
        .where(Task.group_id == group_id)
        .group_by(Comment.task_id)
    )
    attachments_q = (
        select(Attachment.task_id, func.count(Attachment.id))
        .join(Task, Task.id == Attachment.task_id)
        .where(Task.group_id == group_id)
        .group_by(Attachment.task_id)
    )

    comments_rows = (await db.execute(comments_q)).all()
    attachments_rows = (await db.execute(attachments_q)).all()

    # Собираем единую мапу. Если у задачи нет комментов / вложений,
    # её просто не будет в ответе — фронт интерпретирует отсутствие
    # как 0 (так компактнее, чем гонять нули по сети).
    counters: dict[str, dict[str, int]] = {}
    for task_id, count in comments_rows:
        counters.setdefault(str(task_id), {})["comments_count"] = int(count)
    for task_id, count in attachments_rows:
        counters.setdefault(str(task_id), {})["attachments_count"] = int(count)
    return counters


# ===== Получить одну =====

@router.get("/{task_id}", response_model=TaskOut)
async def get_task(
    task_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Task:
    task, _group = await task_with_member_access(task_id, request, db, user_id)
    return task


# ===== Обновить =====

@router.patch(
    "/{task_id}",
    response_model=TaskOut,
    summary="Изменить задачу (автор или owner группы)",
)
async def update_task(
    task_id: UUID,
    payload: TaskUpdate,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Task:
    task, _group = await task_with_modifier_access(task_id, request, db, user_id)

    data = payload.model_dump(exclude_unset=True)

    # Простые поля
    for field in ("title", "description", "priority", "deadline"):
        if field in data:
            setattr(task, field, data[field])

    # Замена ассайнов целиком
    if "assignee_ids" in data:
        new_ids = set(data["assignee_ids"] or [])
        # удаляем старые
        await db.execute(
            TaskAssignee.__table__.delete().where(TaskAssignee.task_id == task.id)
        )
        for uid in new_ids:
            db.add(TaskAssignee(task_id=task.id, user_id=uid))

    # Замена тегов целиком
    if "tag_ids" in data:
        new_tags = data["tag_ids"] or []
        await fetch_tags_for_group(db, task.group_id, new_tags)
        await db.execute(TaskTag.__table__.delete().where(TaskTag.task_id == task.id))
        for tid in set(new_tags):
            db.add(TaskTag(task_id=task.id, tag_id=tid))

    await db.commit()
    return await _reload_task(db, task.id)


# ===== Удалить =====

@router.delete(
    "/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить задачу (автор или owner группы)",
)
async def delete_task(
    task_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    task, _ = await task_with_modifier_access(task_id, request, db, user_id)
    # Снимем интересантов и заголовок ДО удаления — после delete доступа уже нет
    interested = list({str(task.author_id), *(str(a.user_id) for a in task.assignees)})
    task_title = task.title
    group_id = str(task.group_id)
    await db.delete(task)
    await db.commit()
    await publish_event("task.deleted", {
        "task_id": str(task_id),
        "task_title": task_title,
        "group_id": group_id,
        "actor_id": str(user_id),
        "interested_user_ids": interested,
    })


# ===== Изменение статуса (с валидацией по workflow) =====

@router.post(
    "/{task_id}/status",
    response_model=TaskOut,
    summary="Сменить статус задачи (автор/исполнитель/owner). Проверяет переход по workflow.",
)
async def change_task_status(
    task_id: UUID,
    payload: StatusChange,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Task:
    task, _ = await task_with_status_change_access(task_id, request, db, user_id)

    await assert_transition_allowed(
        db, task.group_id, task.status_id, payload.status_id
    )

    old_status_id = task.status_id
    task.status_id = payload.status_id
    await db.commit()

    # Resolve status names for human-readable notifications
    new_status = await db.get(Status, payload.status_id)
    new_status_name = new_status.name if new_status else None
    old_status_name = None
    if old_status_id is not None:
        old_status = await db.get(Status, old_status_id)
        old_status_name = old_status.name if old_status else None

    interested = {str(task.author_id), *(str(a.user_id) for a in task.assignees)}

    # Тянем имя actor-а одним запросом к user_service. Best-effort:
    # если по любой причине не получилось (network / 502), публикуем
    # без actor_name — notification_service умеет отрендерить дефолт.
    actor_name: str | None = None
    try:
        members = await fetch_group_members(task.group_id, _bearer_from(request))
        for m in members:
            user = m.get("user") or {}
            if str(user.get("id")) == str(user_id):
                actor_name = user.get("name") or user.get("login")
                break
    except Exception:
        pass

    await publish_event("task.status_changed", {
        "task_id": str(task.id),
        "task_title": task.title,
        "group_id": str(task.group_id),
        "old_status_id": str(old_status_id) if old_status_id else None,
        "old_status_name": old_status_name,
        "new_status_id": str(payload.status_id),
        "new_status_name": new_status_name,
        "actor_id": str(user_id),
        "actor_name": actor_name,
        "interested_user_ids": list(interested),
    })

    return await _reload_task(db, task.id)


# ===== Управление ассайнами =====

@router.post(
    "/{task_id}/assignees/{assignee_user_id}",
    response_model=TaskOut,
    summary="Добавить исполнителя (автор задачи или owner группы)",
)
async def add_assignee(
    task_id: UUID,
    assignee_user_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Task:
    task, _ = await task_with_modifier_access(task_id, request, db, user_id)

    if assignee_user_id in task.assignee_ids:
        return task  # идемпотентность

    db.add(TaskAssignee(task_id=task.id, user_id=assignee_user_id))
    await db.commit()
    return await _reload_task(db, task.id)


@router.delete(
    "/{task_id}/assignees/{assignee_user_id}",
    response_model=TaskOut,
    summary="Снять исполнителя (автор или owner)",
)
async def remove_assignee(
    task_id: UUID,
    assignee_user_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Task:
    task, _ = await task_with_modifier_access(task_id, request, db, user_id)
    await db.execute(
        TaskAssignee.__table__.delete().where(
            (TaskAssignee.task_id == task.id) & (TaskAssignee.user_id == assignee_user_id)
        )
    )
    await db.commit()
    return await _reload_task(db, task.id)


# ===== helper =====

async def _reload_task(db: AsyncSession, task_id: UUID) -> Task:
    """Перезагружает задачу с подтянутыми relationships."""
    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task
