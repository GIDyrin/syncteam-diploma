"""FastAPI-зависимости для Task Service.

Авторизация по JWT + cross-service вызовы в User Service для проверки membership/role.
"""
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer

from app.config import settings
from app.security import decode_token
from app.storage.cache import get_cached_group, set_cached_group


# tokenUrl ведёт на User Service, но FastAPI его сам не дёргает —
# это просто метаданные для Swagger UI кнопки Authorize.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=True)


def get_current_user_id(token: str = Depends(oauth2_scheme)) -> UUID:
    user_id = decode_token(token)
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user_id


def _bearer_from(request: Request) -> str:
    """Достаёт исходный Authorization-заголовок из текущего запроса."""
    auth = request.headers.get("Authorization") or ""
    if not auth.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing bearer token",
        )
    return auth


async def fetch_group(group_id: UUID, authorization: str) -> dict:
    """Дёргает GET /api/v1/groups/{id} в User Service с проброшенным JWT.

    Read-through кэш: сначала проверяем Redis, если попадание (юзер уже
    проходил эту проверку недавно) — возвращаем без HTTP-вызова.
    Иначе ходим в user_service и кэшируем 200-ответ.

    Возвращает dict группы. Транслирует 401/403/404 как есть.
    """
    # Достаём user_id из JWT для ключа кэша (Authorization уже валидирован выше)
    token = authorization[7:] if authorization.lower().startswith("bearer ") else authorization
    user_id_from_token = decode_token(token)
    if user_id_from_token is not None:
        cached = await get_cached_group(group_id, user_id_from_token)
        if cached is not None:
            return cached

    url = f"{settings.USER_SERVICE_URL}/api/v1/groups/{group_id}"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, headers={"Authorization": authorization})
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"User Service unavailable: {exc}",
        )

    if resp.status_code == 200:
        group_data = resp.json()
        # Кэшируем только успех — 403 для не-участников НЕ кэшируем,
        # чтобы добавленный в группу юзер не ждал TTL.
        if user_id_from_token is not None:
            await set_cached_group(group_id, user_id_from_token, group_data)
        return group_data
    if resp.status_code in (401, 403, 404):
        raise HTTPException(status_code=resp.status_code, detail=resp.json().get("detail", "Forbidden"))
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Unexpected response from User Service: {resp.status_code}",
    )


async def fetch_group_members(group_id: UUID, authorization: str) -> list[dict]:
    """GET /api/v1/groups/{id}/members.

    Возвращает список dict-ов GroupMemberOut (поле `user` — UserPublic).
    Используется чтобы обогатить event-payload именем actor-а перед публикацией
    в RabbitMQ (см. `task.status_changed`). Не кэшируется отдельно — список
    участников меняется чаще чем сама группа, и стоимость одного запроса
    при смене статуса задачи приемлема.

    Транслирует 401/403/404 как есть; на network-error — 502.
    """
    url = f"{settings.USER_SERVICE_URL}/api/v1/groups/{group_id}/members"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, headers={"Authorization": authorization})
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"User Service unavailable: {exc}",
        )

    if resp.status_code == 200:
        return resp.json()
    if resp.status_code in (401, 403, 404):
        raise HTTPException(
            status_code=resp.status_code,
            detail=resp.json().get("detail", "Forbidden"),
        )
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Unexpected response from User Service: {resp.status_code}",
    )


async def require_group_member(
    group_id: UUID,
    request: Request,
    _user_id: UUID = Depends(get_current_user_id),
) -> dict:
    """Возвращает dict группы (включая owner_id), если юзер — её участник."""
    return await fetch_group(group_id, _bearer_from(request))


async def require_group_owner(
    group_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
) -> dict:
    group = await fetch_group(group_id, _bearer_from(request))
    if str(group["owner_id"]) != str(user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only group owner can perform this action",
        )
    return group


# ===== Task-level access helpers =====
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Task


async def load_task_or_404(db: AsyncSession, task_id: UUID) -> Task:
    task = await db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task


async def task_with_member_access(
    task_id: UUID,
    request: Request,
    db: AsyncSession,
    user_id: UUID,
) -> tuple[Task, dict]:
    """Возвращает (task, group_dict). Раскрывает 403 если юзер не член группы."""
    task = await load_task_or_404(db, task_id)
    group = await fetch_group(task.group_id, _bearer_from(request))
    return task, group


async def task_with_modifier_access(
    task_id: UUID,
    request: Request,
    db: AsyncSession,
    user_id: UUID,
) -> tuple[Task, dict]:
    """Доступ для редактирования: автор задачи ИЛИ owner группы."""
    task, group = await task_with_member_access(task_id, request, db, user_id)
    is_author = task.author_id == user_id
    is_owner = str(group["owner_id"]) == str(user_id)
    if not (is_author or is_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only task author or group owner can modify this task",
        )
    return task, group


async def task_with_status_change_access(
    task_id: UUID,
    request: Request,
    db: AsyncSession,
    user_id: UUID,
) -> tuple[Task, dict]:
    """Смена статуса: автор, ассайни ИЛИ owner группы."""
    task, group = await task_with_member_access(task_id, request, db, user_id)
    is_author = task.author_id == user_id
    is_owner = str(group["owner_id"]) == str(user_id)
    is_assignee = user_id in {a.user_id for a in task.assignees}
    if not (is_author or is_owner or is_assignee):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only task author, assignee or group owner can change task status",
        )
    return task, group
