"""Workflow API: статусы и переходы для группы."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import require_group_member, require_group_owner
from app.models import Status, Task, Transition
from app.schemas import (
    StatusCreate,
    StatusOut,
    StatusUpdate,
    TransitionCreate,
    TransitionOut,
    WorkflowOut,
)
from app.services.workflow import init_default_workflow, workflow_exists


router = APIRouter(prefix="/workflows", tags=["workflows"])


# ===== Workflow-инварианты =====
#
# Модель «position defines role»:
#  - Стартовый статус — это статус с min(order) в группе.
#  - Финальный статус — это статус с max(order) в группе.
#  - Поля is_initial / is_terminal — производные, пересчитываются на бэке
#    после каждого изменения структуры (create/update/delete).
#  - Минимум в группе 2 статуса. Удалить «последний» из двух нельзя.
#
# Order в группе всегда плотный диапазон 0..N-1 без дырок:
#  - При вставке в позицию K все статусы с order >= K сдвигаются +1
#  - При удалении статуса с order K все статусы с order > K сдвигаются -1
#  - При смене order: сдвиг диапазона [min(old, new), max(old, new)]
#
# Это даёт интуитивное поведение: «нулевой — стартовый», «последний —
# финальный», без отдельных флажков.


async def _shift_orders(
    db: AsyncSession,
    group_id: UUID,
    *,
    by: int,
    where_clause,
    except_id: UUID | None = None,
) -> None:
    """Прибавить `by` к order'у статусов группы по фильтру."""
    stmt = (
        update(Status)
        .where(Status.group_id == group_id)
        .where(where_clause)
        .values(order=Status.order + by)
    )
    if except_id is not None:
        stmt = stmt.where(Status.id != except_id)
    await db.execute(stmt)


async def _recompute_role_flags(
    db: AsyncSession, group_id: UUID
) -> None:
    """Пересчитать is_initial / is_terminal по текущему order'у.

    Запускается в конце каждой write-операции (create/update/delete).
    Гарантирует инвариант: ровно один статус с min(order) помечен
    is_initial, ровно один с max(order) — is_terminal.

    Реализация в три SQL'а: сначала всем False, потом по min'у — True
    для is_initial, по max'у — True для is_terminal. Дешёво и без
    round-trip'ов на каждый статус.
    """
    # 1. Сбрасываем оба флага у всех
    await db.execute(
        update(Status)
        .where(Status.group_id == group_id)
        .values(is_initial=False, is_terminal=False)
    )

    # 2. Считаем min/max за один запрос
    bounds = (await db.execute(
        select(func.min(Status.order), func.max(Status.order))
        .where(Status.group_id == group_id)
    )).one_or_none()
    if bounds is None or bounds[0] is None:
        return  # пустая группа
    min_order, max_order = bounds

    # 3. Помечаем initial / terminal. Если в группе один статус —
    # он сразу и initial, и terminal (это противоречит логике
    # «минимум 2», но защищает от corrupt-state'ов).
    await db.execute(
        update(Status)
        .where(Status.group_id == group_id, Status.order == min_order)
        .values(is_initial=True)
    )
    await db.execute(
        update(Status)
        .where(Status.group_id == group_id, Status.order == max_order)
        .values(is_terminal=True)
    )


async def _count_statuses(db: AsyncSession, group_id: UUID) -> int:
    """Сколько статусов в группе сейчас."""
    return (await db.execute(
        select(func.count(Status.id)).where(Status.group_id == group_id)
    )).scalar() or 0


async def _max_order(db: AsyncSession, group_id: UUID) -> int | None:
    """Максимальный order в группе (None если группа пустая)."""
    return (await db.execute(
        select(func.max(Status.order)).where(Status.group_id == group_id)
    )).scalar()


# ===== Чтение / инициализация =====

@router.get(
    "/{group_id}",
    response_model=WorkflowOut,
    summary="Получить весь workflow группы (statuses + transitions)",
)
async def get_workflow(
    group_id: UUID,
    _group: dict = Depends(require_group_member),
    db: AsyncSession = Depends(get_db),
) -> WorkflowOut:
    statuses = (await db.execute(
        select(Status).where(Status.group_id == group_id).order_by(Status.order)
    )).scalars().all()
    transitions = (await db.execute(
        select(Transition).where(Transition.group_id == group_id)
    )).scalars().all()
    return WorkflowOut(
        group_id=group_id,
        statuses=[StatusOut.model_validate(s) for s in statuses],
        transitions=[TransitionOut.model_validate(t) for t in transitions],
    )


@router.post(
    "/{group_id}/init",
    response_model=WorkflowOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать дефолтный workflow для группы (идемпотентно)",
)
async def init_workflow(
    group_id: UUID,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> WorkflowOut:
    statuses, transitions = await init_default_workflow(db, group_id)
    return WorkflowOut(
        group_id=group_id,
        statuses=[StatusOut.model_validate(s) for s in statuses],
        transitions=[TransitionOut.model_validate(t) for t in transitions],
    )


# ===== Статусы =====

@router.post(
    "/{group_id}/statuses",
    response_model=StatusOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_status(
    group_id: UUID,
    payload: StatusCreate,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> Status:
    """Создать статус. Роль (initial/terminal) определяется позицией.

    Логика выбора order для нового статуса:
     - payload.is_initial=True → order=0, остальные сдвигаются +1
     - payload.is_terminal=True → order = max+1
     - явный payload.order → вставка на эту позицию, всё что было
       на >=order сдвигается +1
     - ничего не задано → дефолт «перед последним»: новый получает
       order=max, старый last сдвигается на max+1 (т.е. остаётся
       финальным, новый встаёт предпоследним)

    payload.is_initial / is_terminal используются только как UX-шорткаты
    для определения order. На итоговые флаги статуса они не влияют —
    флаги пересчитываются _recompute_role_flags по позиции.
    """
    if payload.is_initial and payload.is_terminal:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="is_initial and is_terminal cannot both be true",
        )

    current_max = await _max_order(db, group_id)
    is_first_status = current_max is None  # пустая группа

    # Определяем целевой order
    if payload.is_initial:
        target_order = 0
    elif payload.is_terminal:
        target_order = (current_max + 1) if current_max is not None else 0
    elif payload.order is not None:
        # Юзер явно указал позицию. Валидируем диапазон: от 0 до max+1.
        # max+1 разрешён — это «вставить в самый конец».
        upper_bound = (current_max + 1) if current_max is not None else 0
        if payload.order < 0 or payload.order > upper_bound:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"order must be between 0 and {upper_bound} inclusive"
                ),
            )
        target_order = payload.order
    else:
        # Дефолт «перед последним» — новый занимает позицию старого
        # последнего, старый сдвигается на max+1 и остаётся финальным.
        target_order = current_max if current_max is not None else 0

    # Сдвигаем существующие статусы с order >= target_order на +1
    if not is_first_status:
        await _shift_orders(
            db, group_id,
            by=1,
            where_clause=(Status.order >= target_order),
        )

    # Создаём новый статус. is_initial / is_terminal перезатрутся в
    # _recompute_role_flags, поэтому здесь ставим False.
    s = Status(
        group_id=group_id,
        name=payload.name,
        color=payload.color,
        order=target_order,
        is_initial=False,
        is_terminal=False,
    )
    db.add(s)

    try:
        await db.flush()  # получаем id и проверяем unique-constraint
    except Exception:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Status with this name already exists in the group",
        )

    await _recompute_role_flags(db, group_id)
    await db.commit()
    await db.refresh(s)
    return s


@router.patch(
    "/{group_id}/statuses/{status_id}",
    response_model=StatusOut,
)
async def update_status(
    group_id: UUID,
    status_id: UUID,
    payload: StatusUpdate,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> Status:
    """Изменить статус. Перемещение позиции — диапазонный сдвиг.

    Если меняется order:
     - new_order < old_order (двигаем вверх): диапазон [new, old)
       сдвигается +1, наш статус занимает new_order
     - new_order > old_order (двигаем вниз): диапазон (old, new]
       сдвигается -1, наш статус занимает new_order
     - new_order == old_order: ничего не делаем

    payload.is_initial / is_terminal — UX-шорткаты, конвертятся в order:
     - is_initial=True → new_order = 0
     - is_terminal=True → new_order = max(others) + 1 (или 0 если других нет)

    Финальные is_initial/is_terminal флаги пересчитывает
    _recompute_role_flags после применения изменений.
    """
    s = await db.get(Status, status_id)
    if s is None or s.group_id != group_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Status not found"
        )

    data = payload.model_dump(exclude_unset=True)

    # Применяем простые поля сразу
    for k in ("name", "color"):
        if k in data:
            setattr(s, k, data[k])

    # Конвертим UX-шорткаты в целевой order
    target_order: int | None = None
    if data.get("is_initial"):
        if data.get("is_terminal"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="is_initial and is_terminal cannot both be true",
            )
        target_order = 0
    elif data.get("is_terminal"):
        max_others = (await db.execute(
            select(func.max(Status.order)).where(
                Status.group_id == group_id,
                Status.id != status_id,
            )
        )).scalar()
        target_order = (max_others + 1) if max_others is not None else 0
    elif "order" in data and data["order"] is not None:
        target_order = data["order"]

    if target_order is not None:
        # Валидация диапазона. После операции order'ы должны остаться
        # плотными 0..N-1, поэтому target должен быть в [0, max].
        # max берём по всей группе включая текущий статус — его и так
        # двигаем, граница расширяется не нужна.
        max_order = await _max_order(db, group_id)
        upper = max_order if max_order is not None else 0
        if target_order < 0 or target_order > upper:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"order must be between 0 and {upper} inclusive",
            )

        old_order = s.order
        if target_order != old_order:
            # Сдвиг диапазона. Используем «парковку» через большое
            # отрицательное значение, чтобы не нарваться на возможный
            # unique constraint на (group_id, order). Если такого
            # constraint нет — можно проще, но на всякий случай.
            PARK = -1_000_000
            s.order = PARK
            await db.flush()  # фиксируем парковку

            if target_order < old_order:
                # Двигаем вверх: сдвигаем диапазон [target, old) на +1
                await _shift_orders(
                    db, group_id,
                    by=1,
                    where_clause=(
                        (Status.order >= target_order)
                        & (Status.order < old_order)
                    ),
                    except_id=status_id,
                )
            else:
                # Двигаем вниз: сдвигаем (old, target] на -1
                await _shift_orders(
                    db, group_id,
                    by=-1,
                    where_clause=(
                        (Status.order > old_order)
                        & (Status.order <= target_order)
                    ),
                    except_id=status_id,
                )

            s.order = target_order

    await _recompute_role_flags(db, group_id)

    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Status with this name already exists in the group",
        )
    await db.refresh(s)
    return s


@router.delete(
    "/{group_id}/statuses/{status_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить статус (опционально переназначить задачи)",
    description=(
        "Прецедент A3 из ТЗ. Если задан query-параметр `reassign_to`, все задачи "
        "в удаляемом статусе будут переведены в указанный целевой статус. "
        "Без параметра — задачи получают `status_id=NULL` (поле зануляется через FK). "
        "Transitions, ссылающиеся на удаляемый статус, удаляются каскадом."
    ),
)
async def delete_status(
    group_id: UUID,
    status_id: UUID,
    reassign_to: UUID | None = Query(
        default=None,
        description="ID статуса, в который перенести задачи перед удалением",
    ),
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> None:
    s = await db.get(Status, status_id)
    if s is None or s.group_id != group_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Status not found")

    # Минимум 2 статуса в группе. Иначе после удаления останется один,
    # который будет одновременно и initial, и terminal — workflow
    # деградирует. Заставляем юзера сначала создать замену.
    count = await _count_statuses(db, group_id)
    if count <= 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Cannot delete: group must have at least 2 statuses. "
                "Create a replacement first."
            ),
        )

    if reassign_to is not None:
        if reassign_to == status_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="reassign_to cannot be the same as status being deleted",
            )
        target = await db.get(Status, reassign_to)
        if target is None or target.group_id != group_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="reassign_to status not found in this group",
            )
        # Переносим все задачи в новый статус
        await db.execute(
            update(Task)
            .where(Task.status_id == status_id)
            .values(status_id=reassign_to)
        )

    deleted_order = s.order
    await db.delete(s)
    await db.flush()

    # Сдвигаем -1 у всех с order больше удалённого. Это гарантирует
    # плотную нумерацию 0..N-1 и автоматическое назначение нового
    # initial/terminal через _recompute_role_flags ниже.
    await _shift_orders(
        db, group_id,
        by=-1,
        where_clause=(Status.order > deleted_order),
    )

    await _recompute_role_flags(db, group_id)
    await db.commit()


# ===== Переходы =====

@router.post(
    "/{group_id}/transitions",
    response_model=TransitionOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_transition(
    group_id: UUID,
    payload: TransitionCreate,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> Transition:
    if payload.from_status_id == payload.to_status_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="from_status_id and to_status_id must differ",
        )

    # Оба статуса должны принадлежать той же группе
    statuses = (await db.execute(
        select(Status).where(
            Status.id.in_([payload.from_status_id, payload.to_status_id])
        )
    )).scalars().all()
    if len(statuses) != 2 or any(s.group_id != group_id for s in statuses):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Both statuses must exist and belong to this group",
        )

    # Из финального статуса задача не может никуда уйти — он на то и
    # финальный (по семантике закрытой задачи). Если кому-то очень нужно
    # — он сначала снимает флаг is_terminal, потом добавляет переход.
    from_status = next(s for s in statuses if s.id == payload.from_status_id)
    if from_status.is_terminal:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create outgoing transition from a terminal status",
        )

    t = Transition(
        group_id=group_id,
        from_status_id=payload.from_status_id,
        to_status_id=payload.to_status_id,
    )
    db.add(t)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transition between these statuses already exists",
        )
    await db.refresh(t)
    return t


@router.delete(
    "/{group_id}/transitions/{transition_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_transition(
    group_id: UUID,
    transition_id: UUID,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> None:
    t = await db.get(Transition, transition_id)
    if t is None or t.group_id != group_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transition not found")
    await db.delete(t)
    await db.commit()


# ===== Теги (часть workflow-настроек группы, A3 в ТЗ) =====
from app.models import Tag
from app.schemas import TagCreate, TagOut, TagUpdate


@router.get(
    "/{group_id}/tags",
    response_model=list[TagOut],
    summary="Список тегов группы",
)
async def list_tags(
    group_id: UUID,
    _group: dict = Depends(require_group_member),
    db: AsyncSession = Depends(get_db),
) -> list[Tag]:
    result = await db.execute(
        select(Tag).where(Tag.group_id == group_id).order_by(Tag.name)
    )
    return list(result.scalars().all())


@router.post(
    "/{group_id}/tags",
    response_model=TagOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать тег (owner)",
)
async def create_tag(
    group_id: UUID,
    payload: TagCreate,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> Tag:
    tag = Tag(group_id=group_id, **payload.model_dump())
    db.add(tag)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Tag with this name already exists in the group",
        )
    await db.refresh(tag)
    return tag


@router.patch(
    "/{group_id}/tags/{tag_id}",
    response_model=TagOut,
)
async def update_tag(
    group_id: UUID,
    tag_id: UUID,
    payload: TagUpdate,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> Tag:
    tag = await db.get(Tag, tag_id)
    if tag is None or tag.group_id != group_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(tag, k, v)
    await db.commit()
    await db.refresh(tag)
    return tag


@router.delete(
    "/{group_id}/tags/{tag_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_tag(
    group_id: UUID,
    tag_id: UUID,
    _group: dict = Depends(require_group_owner),
    db: AsyncSession = Depends(get_db),
) -> None:
    tag = await db.get(Tag, tag_id)
    if tag is None or tag.group_id != group_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    await db.delete(tag)
    await db.commit()
