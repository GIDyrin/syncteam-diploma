"""Эндпоинты для пользователей: профиль, аватар."""
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.models import User
from app.services.avatar import delete_avatar, save_avatar
from app.schemas import UserOut, UserPublic, UserUpdate
from app.security import hash_password, verify_password


router = APIRouter(prefix="/users", tags=["users"])


@router.get("/ping")
async def ping() -> dict:
    return {"pong": True, "service": "user_service"}


@router.get(
    "/me",
    response_model=UserOut,
    summary="Текущий пользователь (по JWT)",
)
async def get_me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@router.post(
    "/me/avatar",
    response_model=UserOut,
    summary="Загрузка аватара (multipart/form-data)",
)
async def upload_avatar(
    file: UploadFile = File(..., description="JPEG/PNG/WEBP, до 5 MB"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    avatar_url = await save_avatar(file, current_user.id)
    current_user.avatar_url = avatar_url
    await db.commit()
    await db.refresh(current_user)
    return current_user

@router.patch(
    "/me",
    response_model=UserOut,
    summary="Обновить профиль (логин, email, пароль, имя)",
)
async def update_me(
    data: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    # Проверка уникальности нового логина
    if data.login is not None and data.login != current_user.login:
        existing = await db.execute(
            select(User).where(User.login == data.login)
        )
        if existing.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Login already taken",
            )
        current_user.login = data.login

    # Проверка уникальности нового email
    if data.email is not None and data.email != current_user.email:
        existing = await db.execute(
            select(User).where(User.email == data.email)
        )
        if existing.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email already taken",
            )
        current_user.email = data.email

    # Обновление имени (None явно не передаётся — только если поле есть в теле)
    if data.name is not None:
        current_user.name = data.name

    # Смена пароля — требует текущий пароль
    if data.new_password is not None:
        if data.current_password is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="current_password is required to set a new password",
            )
        if not verify_password(data.current_password, current_user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Current password is incorrect",
            )
        current_user.password_hash = hash_password(data.new_password)

    await db.commit()
    await db.refresh(current_user)
    return current_user


@router.delete(
    "/me/avatar",
    response_model=UserOut,
    summary="Удалить аватар",
)
async def remove_avatar(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    delete_avatar(current_user.id)
    current_user.avatar_url = None
    await db.commit()
    await db.refresh(current_user)
    return current_user


@router.get(
    "/avatars/{filename}",
    summary="Раздача файла аватара",
    include_in_schema=False,  # внутренняя ручка статики, в Swagger не нужна
)
async def get_avatar_file(filename: str) -> FileResponse:
    # Защита от path traversal
    if "/" in filename or ".." in filename or "\\" in filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename")

    path = settings.AVATAR_DIR / filename
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")
    return FileResponse(path, media_type="image/webp")


@router.get(
    "/{user_id}",
    response_model=UserPublic,
    summary="Публичный профиль пользователя",
)
async def get_user(
    user_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current: User = Depends(get_current_user),  # требуем авторизацию
) -> User:
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user
