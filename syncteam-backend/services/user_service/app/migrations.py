"""Запуск Alembic-миграций программно из FastAPI lifespan.

Зачем: вместо `alembic upgrade head` из shell, мы вызываем то же самое
из Python при старте контейнера. Удобно для docker-compose: ничего
дополнительно настраивать не нужно, контейнер сам себя приведёт в актуальное
состояние при старте.

Поведение:
- Если `MIGRATIONS_ENABLED=true` (по умолчанию) → накатываем миграции до head.
- Если `MIGRATIONS_ENABLED=false` → fallback на старое `Base.metadata.create_all()`.
  Полезно для разработки, когда хочется быстро поэкспериментировать с моделями
  без генерации миграций.
"""
import logging
from pathlib import Path

from alembic import command
from alembic.config import Config


log = logging.getLogger(__name__)


def _alembic_config(database_url: str) -> Config:
    """Собирает Alembic Config с подставленным DATABASE_URL.

    Путь к alembic.ini вычисляется относительно расположения этого файла
    (`app/migrations.py` → `../alembic.ini`).
    """
    service_root = Path(__file__).resolve().parent.parent
    ini_path = service_root / "alembic.ini"
    if not ini_path.exists():
        raise FileNotFoundError(f"alembic.ini not found at {ini_path}")

    cfg = Config(str(ini_path))
    cfg.set_main_option("script_location", str(service_root / "alembic"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    return cfg


def run_migrations(database_url: str) -> None:
    """Накатить все миграции до head.

    Бросает исключение при ошибке — мы хотим, чтобы сервис НЕ стартовал,
    если миграции не прошли (иначе он начнёт работать на устаревшей схеме).
    """
    log.info("[migrations] running alembic upgrade head")
    cfg = _alembic_config(database_url)
    command.upgrade(cfg, "head")
    log.info("[migrations] alembic upgrade head OK")


def stamp_head(database_url: str) -> None:
    """Пометить БД как «соответствующую head» без реального выполнения миграций.

    Используется когда схема уже была создана через `Base.metadata.create_all()`
    и совпадает со схемой baseline-миграции. Запускается один раз вручную:

        docker compose exec user_service python -c \\
            "from app.migrations import stamp_head; from app.config import settings; \\
             stamp_head(settings.DATABASE_URL)"
    """
    log.info("[migrations] running alembic stamp head")
    cfg = _alembic_config(database_url)
    command.stamp(cfg, "head")
    log.info("[migrations] alembic stamp head OK")
