"""Alembic env для user_service.

Запускает миграции в async-режиме поверх asyncpg.

URL БД берётся из app.config (тот же, что для рантайма) — не нужно
дублировать в alembic.ini.

target_metadata = Base.metadata из app.models — это позволяет
autogenerate сравнивать модели Python с реальной схемой БД.
"""
import asyncio
import sys
from logging.config import fileConfig
from pathlib import Path

from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context

# Путь к app.* модулям
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import models  # noqa: F401, E402 — регистрируем все модели в Base.metadata
from app.config import settings  # noqa: E402
from app.database import Base  # noqa: E402


# Alembic Config object — читает из alembic.ini
config = context.config

# Подменяем sqlalchemy.url из настроек (alembic.ini оставляем без url)
config.set_main_option("sqlalchemy.url", settings.DATABASE_URL)

# Логирование
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Offline mode — генерирует SQL-скрипт без подключения к БД.

    Полезно для CI/CD: можно посмотреть что Alembic собрался накатывать,
    без права на запись в БД.
    """
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,  # ловит изменения типов колонок при autogenerate
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Online mode — реальное подключение к БД через asyncpg."""
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
