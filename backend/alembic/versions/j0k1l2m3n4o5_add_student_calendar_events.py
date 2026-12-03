"""add_student_calendar_events

Revision ID: j0k1l2m3n4o5
Revises: i9j0k1l2m3n4
Create Date: 2026-11-28 17:35:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "j0k1l2m3n4o5"
down_revision: Union[str, Sequence[str], None] = "i9j0k1l2m3n4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "student_calendar_events" not in existing_tables:
        op.create_table(
            "student_calendar_events",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(length=120), nullable=False),
            sa.Column("event_date", sa.Date(), nullable=False),
            sa.Column("event_time", sa.String(length=5), nullable=False),
            sa.Column("description", sa.String(length=500), nullable=True),
            sa.Column("reminded_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_student_calendar_events_id", "student_calendar_events", ["id"], unique=False)
        op.create_index("ix_student_calendar_events_student_id", "student_calendar_events", ["student_id"], unique=False)
        op.create_index("ix_student_calendar_events_event_date", "student_calendar_events", ["event_date"], unique=False)
        op.create_index("ix_student_calendar_events_reminded_at", "student_calendar_events", ["reminded_at"], unique=False)
        op.create_index(
            "ix_student_calendar_events_student_date",
            "student_calendar_events",
            ["student_id", "event_date"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "student_calendar_events" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("student_calendar_events")}
        for idx_name in (
            "ix_student_calendar_events_student_date",
            "ix_student_calendar_events_reminded_at",
            "ix_student_calendar_events_event_date",
            "ix_student_calendar_events_student_id",
            "ix_student_calendar_events_id",
        ):
            if idx_name in existing_indexes:
                op.drop_index(idx_name, table_name="student_calendar_events")
        op.drop_table("student_calendar_events")
