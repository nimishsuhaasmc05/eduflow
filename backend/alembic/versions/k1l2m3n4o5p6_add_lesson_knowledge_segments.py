"""add_lesson_knowledge_segments

Revision ID: k1l2m3n4o5p6
Revises: j0k1l2m3n4o5
Create Date: 2026-11-30 23:32:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "k1l2m3n4o5p6"
down_revision: Union[str, Sequence[str], None] = "j0k1l2m3n4o5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "video_knowledge" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("video_knowledge")}
        if "extraction_status" not in cols:
            op.add_column("video_knowledge", sa.Column("extraction_status", sa.String(), nullable=False, server_default="COMPLETED"))
        if "extraction_error" not in cols:
            op.add_column("video_knowledge", sa.Column("extraction_error", sa.Text(), nullable=True))
        if "is_timestamped" not in cols:
            op.add_column("video_knowledge", sa.Column("is_timestamped", sa.Boolean(), nullable=False, server_default=sa.false()))
        if "video_duration_seconds" not in cols:
            op.add_column("video_knowledge", sa.Column("video_duration_seconds", sa.Float(), nullable=True))
        if "content_hash" not in cols:
            op.add_column("video_knowledge", sa.Column("content_hash", sa.String(), nullable=True))
            op.create_index("ix_video_knowledge_content_hash", "video_knowledge", ["content_hash"], unique=False)

    if "lesson_knowledge_segments" not in existing_tables:
        op.create_table(
            "lesson_knowledge_segments",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("video_knowledge_id", sa.Integer(), sa.ForeignKey("video_knowledge.id", ondelete="CASCADE"), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=True),
            sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True),
            sa.Column("segment_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("start_seconds", sa.Float(), nullable=True),
            sa.Column("end_seconds", sa.Float(), nullable=True),
            sa.Column("title", sa.String(), nullable=False),
            sa.Column("concepts", sa.JSON(), nullable=True),
            sa.Column("important_points", sa.JSON(), nullable=True),
            sa.Column("terminology", sa.JSON(), nullable=True),
            sa.Column("source_evidence", sa.Text(), nullable=False),
            sa.Column("is_timestamped", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_lesson_knowledge_segments_id", "lesson_knowledge_segments", ["id"], unique=False)
        op.create_index("ix_lesson_knowledge_segments_vk_id", "lesson_knowledge_segments", ["video_knowledge_id"], unique=False)
        op.create_index("ix_lesson_knowledge_segments_course_id", "lesson_knowledge_segments", ["course_id"], unique=False)
        op.create_index("ix_lesson_knowledge_segments_module_id", "lesson_knowledge_segments", ["module_id"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())
    if "lesson_knowledge_segments" in existing_tables:
        op.drop_table("lesson_knowledge_segments")
