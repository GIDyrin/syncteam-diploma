"""Аутентификация: регистрация, логин, обновление access-токена, logout.

Refresh-токен передаётся через httpOnly cookie:
- Cookie ставится на путь `/api/v1/auth`, чтобы не пробрасывать на все API-вызовы
- `SameSite=Lax` достаточно, потому что фронт и backend на одном origin'е
  (через Nginx Gateway). Если бы фронт был на отдельном домене — нужен `SameSite=None; Secure`.
- В dev (HTTP) `Secure=False`, в prod (HTTPS) `Secure=True` — управляется COOKIE_SECURE.

Access-токен возвращается в JSON-теле — фронт держит его в Zustand
в памяти и кладёт в `Authorization: Bearer ...` для всех остальных запросов.
"""
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import User
from app.schemas import AccessTokenOnly, UserCreate, UserOut
from app.security import create_access_token, hash_password, verify_password
from app.storage.refresh import (
    consume_refresh_token,
    issue_refresh_token,
    revoke_refresh_token,
)


router = APIRouter(prefix="/auth", tags=["auth"])


REFRESH_COOKIE_NAME = "refresh_token"
REFRESH_COOKIE_PATH = "/api/v1/auth"


def _set_refresh_cookie(response: Response, refresh_token: str, max_age: int) -> None:
    """Установить httpOnly cookie с refresh-токеном.

    Параметры:
    - httponly=True: JS не может прочитать (защита от XSS)
    - samesite="lax": cookie шлётся при навигации, но не при cross-site fetch
                       (защита от большинства CSRF-сценариев)
    - secure: только HTTPS — в dev отключено через настройку
    - path: ограничение скоупа cookie на /api/v1/auth/*
    """
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=max_age,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
    )


@router.post(
    "/register",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Регистрация нового пользователя",
)
async def register(
    payload: UserCreate,
    db: AsyncSession = Depends(get_db),
) -> User:
    existing = await db.execute(
        select(User).where(
            or_(User.login == payload.login, User.email == payload.email)
        )
    )
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User with this login or email already exists",
        )

    user = User(
        login=payload.login,
        email=payload.email,
        name=payload.name,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@router.post(
    "/login",
    response_model=AccessTokenOnly,
    summary="Логин: возвращает access в JSON, refresh в httpOnly cookie",
    description=(
        "Стандартный OAuth2 password flow. В поле **username** Swagger UI вводи свой "
        "`login` (не email). Возвращает access-токен в теле; refresh кладётся в "
        "httpOnly cookie `refresh_token` с путём `/api/v1/auth`."
    ),
)
async def login(
    response: Response,
    form: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db),
) -> AccessTokenOnly:
    result = await db.execute(select(User).where(User.login == form.username))
    user = result.scalar_one_or_none()

    if user is None or not verify_password(form.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect login or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token, access_expires = create_access_token(user.id)
    refresh_token, refresh_expires = await issue_refresh_token(user.id)

    _set_refresh_cookie(response, refresh_token, refresh_expires)

    return AccessTokenOnly(access_token=access_token, expires_in=access_expires)


@router.post(
    "/refresh",
    response_model=AccessTokenOnly,
    summary="Обновить access-токен. Refresh читается из httpOnly cookie",
    description=(
        "Фронт вызывает этот эндпойнт когда access-токен истёк. "
        "Refresh-токен берётся из httpOnly cookie автоматически (фронт его не видит)."
    ),
)
async def refresh(
    refresh_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
) -> AccessTokenOnly:
    if not refresh_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No refresh token cookie",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id = await consume_refresh_token(refresh_token)
    if user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token, access_expires = create_access_token(user_id)
    return AccessTokenOnly(access_token=access_token, expires_in=access_expires)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Logout: инвалидирует refresh + удаляет cookie",
)
async def logout(
    response: Response,
    refresh_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
) -> None:
    if refresh_token:
        await revoke_refresh_token(refresh_token)
    _clear_refresh_cookie(response)
