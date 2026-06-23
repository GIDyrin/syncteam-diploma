"""Общие FastAPI-зависимости."""
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User
from app.security import decode_token


# tokenUrl относительно корня сервиса — Swagger UI рисует кнопку "Authorize" по нему
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    credentials_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    user_id = decode_token(token)
    if user_id is None:
        raise credentials_exc

    user = await db.get(User, user_id)
    if user is None:
        raise credentials_exc
    return user


# ===== Group helpers (используются в роутерах) =====
from uuid import UUID

from app.models import Group, GroupMember
from sqlalchemy import select


async def get_group_or_404(
    group_id: UUID,
    db: AsyncSession,
) -> Group:
    group = await db.get(Group, group_id)
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found")
    return group


async def is_member(db: AsyncSession, group_id: UUID, user_id: UUID) -> bool:
    result = await db.execute(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
        )
    )
    return result.scalar_one_or_none() is not None


async def require_member(
    db: AsyncSession, group: Group, user_id: UUID
) -> None:
    if user_id == group.owner_id:
        return
    if not await is_member(db, group.id, user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this group")


def require_owner(group: Group, user_id: UUID) -> None:
    if group.owner_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only group owner can perform this action",
        )
