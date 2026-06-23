from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str
    REDIS_URL: str = "redis://redis:6379/1"
    RABBITMQ_URL: str = "amqp://guest:guest@rabbitmq:5672/"

    # JWT (тот же секрет что в user_service — для общей валидации)
    JWT_SECRET: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"

    # Cross-service
    USER_SERVICE_URL: str = "http://user_service:8000"
    # Кэш membership/role в Redis. 0 = отключить.
    # Стандарт для замкнутой группы: 60 секунд (изменения видны в течение минуты).
    GROUP_CACHE_TTL_S: int = 60

    SERVICE_NAME: str = "task_service"

    # Миграции: при старте сервиса запускать alembic upgrade head.
    # false → fallback к Base.metadata.create_all() (только для dev).
    MIGRATIONS_ENABLED: bool = True

    # ========== Attachments ==========
    # По образцу AVATAR_* в user_service.
    # Файлы лежат на персистентном volume; в БД храним только метаданные.
    ATTACHMENT_DIR: Path = Path("/app/attachments")
    ATTACHMENT_MAX_SIZE_MB: int = 10
    # URL-префикс для раздачи файла. Должен совпадать с маршрутом в роутере
    # (см. app/routers/attachments.py — там GET /tasks/attachments/{filename}).
    ATTACHMENT_URL_PREFIX: str = "/api/v1/tasks/attachments"
    # Сколько вложений можно прикрепить к одной задаче.
    # Защита от заливки 1000 файлов и забивания диска.
    ATTACHMENT_MAX_PER_TASK: int = 20

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

# Гарантируем что директория существует ещё до старта lifespan'а.
settings.ATTACHMENT_DIR.mkdir(parents=True, exist_ok=True)
