from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    REDIS_URL: str = "redis://redis:6379/3"
    RABBITMQ_URL: str = "amqp://guest:guest@rabbitmq:5672/"

    # JWT (тот же секрет, что в user_service — для локальной валидации токенов)
    JWT_SECRET: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"

    # SMTP
    # Mode определяет как отправлять email:
    #   dev      → письма НЕ отправляются, только в логи (по умолчанию)
    #   mailhog  → fake-SMTP для разработки (без TLS и auth)
    #   starttls → реальный SMTP с STARTTLS (Gmail/Yandex/Mailtrap, обычно порт 587)
    #   ssl      → реальный SMTP с SSL on connect (обычно порт 465)
    SMTP_MODE: str = "dev"

    SMTP_HOST: str = "localhost"
    SMTP_PORT: int = 1025
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "noreply@syncteam.local"
    SMTP_TIMEOUT_S: int = 10

    # Frontend URL для генерации ссылок-приглашений (пока через gateway)
    FRONTEND_BASE_URL: str = "http://localhost:8080"

    SERVICE_NAME: str = "notification_service"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
