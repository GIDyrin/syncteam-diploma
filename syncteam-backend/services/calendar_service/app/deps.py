"""FastAPI-зависимости для Calendar Service.

Авторизация по JWT + cross-service вызовы:
- User Service для проверки membership/owner группы
- Task Service для подтягивания задачи при преобразовании task → event (A8)
"""
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer

from app.config import settings
from app.security import decode_token
from app.storage.cache import get_cached_group, set_cached_group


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
    auth = request.headers.get("Authorization") or ""
    if not auth.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing bearer token",
        )
    return auth


# ===== User Service =====

async def fetch_group(group_id: UUID, authorization: str) -> dict:
    """GET /api/v1/groups/{id} в User Service. Read-through кэш по (group_id, user_id).

    При попадании в Redis возвращаем без HTTP-вызова.
    Транслирует 401/403/404 как есть.
    """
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
        data = resp.json()
        if user_id_from_token is not None:
            await set_cached_group(group_id, user_id_from_token, data)
        return data
    if resp.status_code in (401, 403, 404):
        raise HTTPException(status_code=resp.status_code, detail=resp.json().get("detail", "Forbidden"))
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Unexpected response from User Service: {resp.status_code}",
    )


async def fetch_group_members(group_id: UUID, authorization: str) -> list[dict]:
    """GET /api/v1/groups/{id}/members. Возвращает список UserPublic-ов с joined_at/is_owner."""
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
        raise HTTPException(status_code=resp.status_code, detail=resp.json().get("detail", "Forbidden"))
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Unexpected response from User Service: {resp.status_code}",
    )


async def require_group_member(
    group_id: UUID,
    request: Request,
    _user_id: UUID = Depends(get_current_user_id),
) -> dict:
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


# ===== Task Service =====

async def fetch_task(task_id: UUID, authorization: str) -> dict:
    """GET /api/v1/tasks/{id} в Task Service для прецедента A8."""
    url = f"{settings.TASK_SERVICE_URL}/api/v1/tasks/{task_id}"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, headers={"Authorization": authorization})
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Task Service unavailable: {exc}",
        )

    if resp.status_code == 200:
        return resp.json()
    if resp.status_code in (401, 403, 404):
        raise HTTPException(status_code=resp.status_code, detail=resp.json().get("detail", "Not found"))
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Unexpected response from Task Service: {resp.status_code}",
    )
