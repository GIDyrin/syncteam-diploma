from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.user import UserPublic


class GroupCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)


class GroupUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)


class GroupOut(BaseModel):
    id: UUID
    name: str
    description: str | None = None
    owner_id: UUID
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class GroupTransferOwnership(BaseModel):
    """Передача владения группой другому участнику."""
    new_owner_id: UUID


class GroupMemberOut(BaseModel):
    user: UserPublic
    joined_at: datetime
    is_owner: bool

    model_config = ConfigDict(from_attributes=True)
