from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.task import TaskPriority
from app.schemas.tag import TagOut
from app.schemas.workflow import StatusOut


class TaskCreate(BaseModel):
    group_id: UUID
    title: str = Field(..., min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=10_000)
    priority: TaskPriority = TaskPriority.medium
    deadline: datetime | None = None

    # При создании можно опционально указать стартовый статус;
    # если не указан — будет подставлен is_initial из workflow группы.
    status_id: UUID | None = None

    assignee_ids: list[UUID] = Field(default_factory=list)
    tag_ids: list[UUID] = Field(default_factory=list)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=10_000)
    priority: TaskPriority | None = None
    deadline: datetime | None = None
    # Список ассайнов/тегов: если поле передано — полностью заменит текущий набор.
    assignee_ids: list[UUID] | None = None
    tag_ids: list[UUID] | None = None


class StatusChange(BaseModel):
    status_id: UUID


class TaskOut(BaseModel):
    id: UUID
    group_id: UUID
    title: str
    description: str | None = None
    priority: TaskPriority
    deadline: datetime | None = None

    author_id: UUID
    assignee_ids: list[UUID] = Field(default_factory=list)

    status: StatusOut | None = None
    tags: list[TagOut] = Field(default_factory=list)

    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
