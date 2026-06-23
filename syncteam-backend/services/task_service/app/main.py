import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import models  # noqa: F401  — регистрация всех моделей в Base.metadata
from app.database import init_db
from app.events.consumer import start_consumer, stop_consumer
from app.events.publisher import close_publisher, init_publisher
from app.routers import attachments, comments, tasks, workflows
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
    title="SyncTeam — Task Service",
    description="Задачи, комментарии, теги, workflow, прикрепление файлов. Публикует события в RabbitMQ. Auto-init workflow по group.created. Кэширует роли в Redis.",
    version="0.8.0",
    lifespan=lifespan,
    docs_url="/api/v1/tasks/docs",
    openapi_url="/api/v1/tasks/openapi.json",
    redoc_url=None,
)

app.include_router(tasks.router, prefix="/api/v1")
app.include_router(comments.router, prefix="/api/v1")
app.include_router(attachments.router, prefix="/api/v1")
app.include_router(workflows.router, prefix="/api/v1")


@app.get("/health", tags=["meta"])
async def health() -> dict:
    return {"status": "ok", "service": "task_service"}
