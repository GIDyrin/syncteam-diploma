"""Модели календаря: Event и EventInvitation (RSVP).

ER:
- Event: групповое или личное (group_id может быть NULL для приватных событий
  в перспективе; в текущей реализации все события — групповые, group_id NOT NULL).
- EventInvitation: composite key (event_id, user_id), статус RSVP.
- task_id у Event — связь A8 «преобразование задачи в событие». NULL для обычных событий.

Все datetime — timezone-aware (TIMESTAMPTZ). Решение зафиксировано на уровне проекта
ещё в фиксе bcrypt/passlib — единый стандарт для всех сервисов.
"""
import enum
from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class RsvpStatus(str, enum.Enum):
    pending = "pending"
    accepted = "accepted"
    declined = "declined"
    maybe = "maybe"


class Event(Base):
    __tablename__ = "events"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    location: Mapped[str | None] = mapped_column(String(255), nullable=True)

    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)

    group_id: Mapped[UUID] = mapped_column(index=True)
    creator_id: Mapped[UUID]
    # Связь с задачей (прецедент A8). NULL для обычных событий.
    task_id: Mapped[UUID | None] = mapped_column(nullable=True, index=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    invitations: Mapped[list["EventInvitation"]] = relationship(
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class EventInvitation(Base):
    __tablename__ = "event_invitations"
    __table_args__ = (
        UniqueConstraint("event_id", "user_id", name="uq_event_invitation_user"),
    )

    event_id: Mapped[UUID] = mapped_column(
        ForeignKey("events.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[UUID] = mapped_column(primary_key=True)
    response_status: Mapped[RsvpStatus] = mapped_column(
        SAEnum(RsvpStatus, name="rsvp_status"),
        default=RsvpStatus.pending,
    )
    responded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    invited_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
