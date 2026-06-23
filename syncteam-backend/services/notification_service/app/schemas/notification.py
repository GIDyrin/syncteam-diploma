from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class NotificationOut(BaseModel):
    """In-app уведомление, как оно лежит в Redis и отдаётся в API."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    type: str
    title: str
    body: str
    data: dict[str, Any] = {}
    created_at: datetime
    read: bool


class UnreadCount(BaseModel):
    unread: int
