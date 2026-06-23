import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import models  # noqa: F401
from app.database import init_db
from app.events.publisher import close_publisher, init_publisher
from app.routers import auth, groups, invitations, users
from app.storage.refresh import close_redis


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await init_publisher()
    yield
    await close_publisher()
    await close_redis()


app = FastAPI(
    title="SyncTeam — User Service",
    description=(
        "Identity, группы, приглашения, аватары. "
        "Access (15m) + refresh (30d) токены. Публикует события в RabbitMQ."
    ),
    version="0.6.0",
    lifespan=lifespan,
    # Swagger доступен через gateway: http://localhost:8080/api/v1/users/docs
    docs_url="/api/v1/users/docs",
    openapi_url="/api/v1/users/openapi.json",
    redoc_url=None,
)

app.include_router(auth.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(groups.router, prefix="/api/v1")
app.include_router(invitations.router, prefix="/api/v1")


@app.get("/health", tags=["meta"])
async def health() -> dict:
    return {"status": "ok", "service": "user_service"}
