import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.events.consumer import start_consumer, stop_consumer
from app.routers import notifications
from app.storage.notifications import close_redis


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await start_consumer()
    yield
    await stop_consumer()
    await close_redis()


app = FastAPI(
    title="SyncTeam — Notification Service",
    description=(
        "In-app уведомления (Redis) и email (aiosmtplib + Jinja2). "
        "Подписан на topic exchange `syncteam.events` в RabbitMQ."
    ),
    version="0.4.0",
    lifespan=lifespan,
    docs_url="/api/v1/notifications/docs",
    openapi_url="/api/v1/notifications/openapi.json",
    redoc_url=None,
)

app.include_router(notifications.router, prefix="/api/v1")


@app.get("/health", tags=["meta"])
async def health() -> dict:
    return {"status": "ok", "service": "notification_service"}
