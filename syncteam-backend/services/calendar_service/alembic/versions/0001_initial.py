"""initial schema (events, event_invitations)

Revision ID: 0001_initial
Revises:
Create Date: 2026-04-30 13:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision: str = "0001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ===== events =====
    op.create_table(
        "events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("location", sa.String(255), nullable=True),
        sa.Column("start_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("group_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("creator_id", postgresql.UUID(as_uuid=True), nullable=False),
        # task_id - связь A8 «задача → событие»
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_events_start_time", "events", ["start_time"])
    op.create_index("ix_events_end_time", "events", ["end_time"])
    op.create_index("ix_events_group_id", "events", ["group_id"])
    op.create_index("ix_events_task_id", "events", ["task_id"])

    # ===== event_invitations =====
    rsvp_enum = postgresql.ENUM(
        "pending", "accepted", "declined", "maybe",
        name="rsvp_status",
        create_type=True,
    )
    rsvp_enum.create(op.get_bind(), checkfirst=True)

    op.create_table(
        "event_invitations",
        sa.Column(
            "event_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("events.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "response_status",
            postgresql.ENUM(
                "pending", "accepted", "declined", "maybe",
                name="rsvp_status",
                create_type=False,
            ),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "invited_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint("event_id", "user_id", name="uq_event_invitation_user"),
    )


def downgrade() -> None:
    op.drop_table("event_invitations")
    op.execute("DROP TYPE IF EXISTS rsvp_status")

    op.drop_index("ix_events_task_id", table_name="events")
    op.drop_index("ix_events_group_id", table_name="events")
    op.drop_index("ix_events_end_time", table_name="events")
    op.drop_index("ix_events_start_time", table_name="events")
    op.drop_table("events")
