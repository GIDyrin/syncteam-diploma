import asyncio
import logging

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


log = logging.getLogger(__name__)

engine = create_async_engine(settings.DATABASE_URL, echo=False, future=True)
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        yield session


async def init_db() -> None:
    """Инициализация БД при старте сервиса.

    Поведение зависит от `MIGRATIONS_ENABLED` в настройках:
    - `true` (по умолчанию) → запускаем `alembic upgrade head`. Накатываем все
      миграции до последней. Безопасно при повторных запусках (Alembic сам
      понимает, какие миграции уже применены).
    - `false` → fallback к `Base.metadata.create_all()` (legacy-режим).
      Создаст таблицы, которых нет, но НЕ изменит существующие. Используется
      для быстрых dev-итераций без генерации миграций.

    Alembic дёргается синхронно, поэтому оборачиваем в `run_in_executor`,
    чтобы не блокировать event loop.
    """
    if settings.MIGRATIONS_ENABLED:
        # Импорт здесь, чтобы не тащить alembic при отключённых миграциях
        from app.migrations import run_migrations

        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, run_migrations, settings.DATABASE_URL)
    else:
        log.warning(
            "[init_db] MIGRATIONS_ENABLED=false, fallback to Base.metadata.create_all "
            "(не используй на проде!)"
        )
        async with engine.begin() as conn:
            # Подтягиваем все модели в Base.metadata
            from app import models  # noqa: F401

            await conn.run_sync(Base.metadata.create_all)
