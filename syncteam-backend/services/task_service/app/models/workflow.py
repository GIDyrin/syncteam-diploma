from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Status(Base):
    __tablename__ = "statuses"
    __table_args__ = (
        UniqueConstraint("group_id", "name", name="uq_status_group_name"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    group_id: Mapped[UUID] = mapped_column(index=True)
    name: Mapped[str] = mapped_column(String(50))
    order: Mapped[int] = mapped_column(Integer, default=0)
    color: Mapped[str | None] = mapped_column(String(9), nullable=True)
    is_initial: Mapped[bool] = mapped_column(Boolean, default=False)
    is_terminal: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Transition(Base):
    __tablename__ = "transitions"
    __table_args__ = (
        UniqueConstraint("from_status_id", "to_status_id", name="uq_transition_from_to"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    group_id: Mapped[UUID] = mapped_column(index=True)
    from_status_id: Mapped[UUID] = mapped_column(
        ForeignKey("statuses.id", ondelete="CASCADE")
    )
    to_status_id: Mapped[UUID] = mapped_column(
        ForeignKey("statuses.id", ondelete="CASCADE")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
