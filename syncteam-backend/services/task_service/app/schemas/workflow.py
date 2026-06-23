from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


HEX_COLOR = r"^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$"


class StatusCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=50)
    order: int = Field(default=0, ge=0)
    color: str | None = Field(default=None, pattern=HEX_COLOR)
    is_initial: bool = False
    is_terminal: bool = False


class StatusUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=50)
    order: int | None = Field(default=None, ge=0)
    color: str | None = Field(default=None, pattern=HEX_COLOR)
    is_initial: bool | None = None
    is_terminal: bool | None = None


class StatusOut(BaseModel):
    id: UUID
    group_id: UUID
    name: str
    order: int
    color: str | None = None
    is_initial: bool
    is_terminal: bool

    model_config = ConfigDict(from_attributes=True)


class TransitionCreate(BaseModel):
    from_status_id: UUID
    to_status_id: UUID


class TransitionOut(BaseModel):
    id: UUID
    from_status_id: UUID
    to_status_id: UUID

    model_config = ConfigDict(from_attributes=True)


class WorkflowOut(BaseModel):
    group_id: UUID
    statuses: list[StatusOut]
    transitions: list[TransitionOut]
