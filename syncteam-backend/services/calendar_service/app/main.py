import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import models 
from app.database import init_db
from app.events.consumer import start_consumer, stop_consumer
from app.events.publisher import close_publisher, init_publisher
from app.routers import events
from app.storage.cache import close_redis as close_cache_redis


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await init_publisher()
    await start_consumer()
    yield
    await stop_consumer()
    await close_publisher()
    await close_cache_redis()


app = FastAPI(
    title="SyncTeam — Calendar Service",
    description=(
        "События календаря, проверка доступности участников, "
        "преобразование задач в события (A8). Публикует события в RabbitMQ."
    ),
    version="0.3.0",
    lifespan=lifespan,
    docs_url="/api/v1/events/docs",
    openapi_url="/api/v1/events/openapi.json",
    redoc_url=None,
)

app.include_router(events.router, prefix="/api/v1")


@app.get("/health", tags=["meta"])
async def health() -> dict:
    return {"status": "ok", "service": "calendar_service"}
