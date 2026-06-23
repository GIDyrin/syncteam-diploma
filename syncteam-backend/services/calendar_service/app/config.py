from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str
    REDIS_URL: str = "redis://redis:6379/2"
    RABBITMQ_URL: str = "amqp://guest:guest@rabbitmq:5672/"

    # JWT (общий между сервисами для локальной валидации)
    JWT_SECRET: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"

    # Cross-service
    USER_SERVICE_URL: str = "http://user_service:8000"
    TASK_SERVICE_URL: str = "http://task_service:8000"

    # Кэш cross-service вызовов в user_service (см. storage/cache.py)
    # 0 = выключить кэш и ходить напрямую при каждом запросе
    GROUP_CACHE_TTL_S: int = 60

    SERVICE_NAME: str = "calendar_service"

    # Миграции: при старте сервиса запускать alembic upgrade head.
    # false → fallback к Base.metadata.create_all() (только для dev).
    MIGRATIONS_ENABLED: bool = True

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
