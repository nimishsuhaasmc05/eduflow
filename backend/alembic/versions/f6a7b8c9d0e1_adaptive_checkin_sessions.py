"""adaptive_checkin_sessions

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-11-27 18:45:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, Sequence[str], None] = "e5f6a7b8c9d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "adaptive_checkin_sessions",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("session_uuid", sa.String(length=64), nullable=False),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=False),
        sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="OFFERED"),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("evidence_summary", sa.JSON(), nullable=False),
        sa.Column("questions_json", sa.JSON(), nullable=True),
        sa.Column("responses_json", sa.JSON(), nullable=True),
        sa.Column("score_percentage", sa.Float(), nullable=True),
        sa.Column("offered_at", sa.DateTime(), nullable=False),
        sa.Column("responded_at", sa.DateTime(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.Column("cooldown_until", sa.DateTime(), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_adaptive_checkin_sessions_id", "adaptive_checkin_sessions", ["id"], unique=False)
    op.create_index("ix_adaptive_checkin_sessions_session_uuid", "adaptive_checkin_sessions", ["session_uuid"], unique=True)
    op.create_index("ix_adaptive_checkin_sessions_student_id", "adaptive_checkin_sessions", ["student_id"], unique=False)
    op.create_index("ix_adaptive_checkin_sessions_course_id", "adaptive_checkin_sessions", ["course_id"], unique=False)
    op.create_index("ix_adaptive_checkin_sessions_module_id", "adaptive_checkin_sessions", ["module_id"], unique=False)
    op.create_index("ix_adaptive_checkin_sessions_status", "adaptive_checkin_sessions", ["status"], unique=False)
    op.create_index(
        "ix_adaptive_checkin_cooldown",
        "adaptive_checkin_sessions",
        ["student_id", "course_id", "module_id", "cooldown_until"],
        unique=False,
    )
    op.create_index(
        "uq_adaptive_checkin_active_student_course",
        "adaptive_checkin_sessions",
        ["student_id", "course_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('OFFERED', 'ACCEPTED')"),
        sqlite_where=sa.text("status IN ('OFFERED', 'ACCEPTED')"),
    )


def downgrade() -> None:
    op.drop_index("uq_adaptive_checkin_active_student_course", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_cooldown", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_sessions_status", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_sessions_module_id", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_sessions_course_id", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_sessions_student_id", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_sessions_session_uuid", table_name="adaptive_checkin_sessions")
    op.drop_index("ix_adaptive_checkin_sessions_id", table_name="adaptive_checkin_sessions")
    op.drop_table("adaptive_checkin_sessions")
