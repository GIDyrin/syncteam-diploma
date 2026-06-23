from datetime import datetime
from typing import Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.event import RsvpStatus


# ===== Создание / обновление =====

class EventCreate(BaseModel):
    group_id: UUID
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    location: str | None = Field(default=None, max_length=255)
    start_time: datetime
    end_time: datetime
    invitee_ids: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check_times(self) -> Self:
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class EventUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    location: str | None = Field(default=None, max_length=255)
    start_time: datetime | None = None
    end_time: datetime | None = None

    @model_validator(mode="after")
    def _check_times(self) -> Self:
        if self.start_time is not None and self.end_time is not None:
            if self.end_time <= self.start_time:
                raise ValueError("end_time must be after start_time")
        return self


# ===== A8: преобразование задачи в событие =====

class EventFromTask(BaseModel):
    """Создать событие на основе задачи. Невалидируем end>start здесь —
    клиент может прислать только start_time, длительность по умолчанию 1 час."""
    task_id: UUID
    start_time: datetime
    end_time: datetime | None = None  # если не задано, +1 час от start_time
    location: str | None = Field(default=None, max_length=255)
    # invitee_ids опционально: если не заданы, берём всех ассайни задачи
    invitee_ids: list[UUID] | None = None


# ===== RSVP (U7) =====

class RsvpUpdate(BaseModel):
    response_status: RsvpStatus


# ===== Output =====

class EventInvitationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    response_status: RsvpStatus
    responded_at: datetime | None
    invited_at: datetime


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    description: str | None
    location: str | None
    start_time: datetime
    end_time: datetime
    group_id: UUID
    creator_id: UUID
    task_id: UUID | None
    invitations: list[EventInvitationOut]
    created_at: datetime
    updated_at: datetime


# ===== Availability =====

class EventConflict(BaseModel):
    """Краткая информация о пересекающемся событии."""
    event_id: UUID
    title: str
    start_time: datetime
    end_time: datetime


class UserAvailability(BaseModel):
    user_id: UUID
    is_available: bool
    conflicts: list[EventConflict]


class AvailabilitySlot(BaseModel):
    """Ответ на GET /availability."""
    from_time: datetime = Field(alias="from")
    to_time: datetime = Field(alias="to")
    users: list[UserAvailability]

    model_config = ConfigDict(populate_by_name=True)
