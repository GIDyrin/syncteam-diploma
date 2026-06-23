from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str
    REDIS_URL: str = "redis://redis:6379/0"
    RABBITMQ_URL: str = "amqp://guest:guest@rabbitmq:5672/"

    # JWT
    JWT_SECRET: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    # Access-токен — короткий (15 минут). Долго жить ему нельзя:
    # отозвать JWT нельзя, пока не истёк.
    JWT_EXPIRE_MINUTES: int = 15
    # Refresh-токен — длинный (30 дней). Хранится в Redis, можно отозвать.
    REFRESH_EXPIRE_DAYS: int = 30

    # Cookie для refresh-токена.
    # В dev (HTTP) — false. В prod (HTTPS) — выставить в true.
    COOKIE_SECURE: bool = False

    # Avatars
    AVATAR_DIR: Path = Path("/app/avatars")
    AVATAR_MAX_SIZE_MB: int = 5
    AVATAR_SIZE_PX: int = 256
    AVATAR_URL_PREFIX: str = "/api/v1/users/avatars"

    SERVICE_NAME: str = "user_service"

    # Миграции: при старте сервиса запускать alembic upgrade head.
    # false → fallback к Base.metadata.create_all() (только для dev).
    MIGRATIONS_ENABLED: bool = True

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

# Гарантируем что директория существует
settings.AVATAR_DIR.mkdir(parents=True, exist_ok=True)
