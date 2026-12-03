"""remediate_explainer_and_indexes

Revision ID: h8i9j0k1l2m3
Revises: g7h8i9j0k1l2
Create Date: 2026-11-27 21:30:00.000000
"""
from typing import Sequence, Union
from alembic import context, op
import sqlalchemy as sa


revision: str = "h8i9j0k1l2m3"
down_revision: Union[str, Sequence[str], None] = "g7h8i9j0k1l2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Indexes newly introduced by h8i9j0k1l2m3 to achieve ORM parity
REMEDIATION_INDEXES = [
    ("ix_users_verification_token_hash", "users", ["verification_token_hash"], False),
    ("ix_ai_generated_videos_module_id", "ai_generated_videos", ["module_id"], False),
    ("ix_ai_generated_videos_course_id", "ai_generated_videos", ["course_id"], False),
    ("ix_ai_generated_videos_status", "ai_generated_videos", ["status"], False),
    ("ix_video_explainer_interactions_module_id", "video_explainer_interactions", ["module_id"], False),
    ("ix_adaptive_practice_sessions_module_id", "adaptive_practice_sessions", ["module_id"], False),
    ("ix_adaptive_practice_sessions_revision_task_id", "adaptive_practice_sessions", ["revision_task_id"], False),
    ("ix_adaptive_revision_tasks_module_id", "adaptive_revision_tasks", ["module_id"], False),
    ("ix_proctoring_events_id", "proctoring_events", ["id"], False),
    ("ix_proctoring_retry_approvals_id", "proctoring_retry_approvals", ["id"], False),
]

# Indexes expected on tables reconciled in g7h8i9j0k1l2 (ensured if tables pre-existed without them)
G7H8_ENSURED_INDEXES = [
    ("ix_certificates_id", "certificates", ["id"], False),
    ("ix_activity_events_id", "activity_events", ["id"], False),
    ("ix_activity_events_student_id", "activity_events", ["student_id"], False),
    ("ix_activity_events_event_type", "activity_events", ["event_type"], False),
    ("ix_activity_events_created_at", "activity_events", ["created_at"], False),
    ("ix_intervention_logs_id", "intervention_logs", ["id"], False),
    ("ix_intervention_logs_student_id", "intervention_logs", ["student_id"], False),
    ("ix_intervention_logs_intervention_id", "intervention_logs", ["intervention_id"], True),
    ("ix_live_classes_id", "live_classes", ["id"], False),
    ("ix_live_classes_class_code", "live_classes", ["class_code"], True),
    ("ix_live_classes_join_token", "live_classes", ["join_token"], True),
    ("ix_live_class_participants_id", "live_class_participants", ["id"], False),
    ("ix_class_engagement_samples_id", "class_engagement_samples", ["id"], False),
    ("ix_class_events_id", "class_events", ["id"], False),
    ("ix_class_quizzes_id", "class_quizzes", ["id"], False),
    ("ix_class_quiz_attempts_id", "class_quiz_attempts", ["id"], False),
    ("ix_class_reports_id", "class_reports", ["id"], False),
    ("ix_rag_chunks_id", "rag_chunks", ["id"], False),
    ("ix_rag_chunks_course_id", "rag_chunks", ["course_id"], False),
    ("ix_rag_chunks_module_id", "rag_chunks", ["module_id"], False),
    ("ix_video_knowledge_id", "video_knowledge", ["id"], False),
    ("ix_video_knowledge_video_id", "video_knowledge", ["video_id"], False),
    ("ix_video_knowledge_video_url", "video_knowledge", ["video_url"], False),
]


def _is_offline() -> bool:
    try:
        return bool(context.is_offline_mode())
    except Exception:
        return False


def _upgrade_offline() -> None:
    op.execute(
        sa.text(
            "UPDATE video_explainer_interactions "
            "SET video_timestamp_seconds = timestamp_seconds "
            "WHERE timestamp_seconds IS NOT NULL "
            "AND timestamp_seconds <> 0.0 "
            "AND (video_timestamp_seconds IS NULL OR video_timestamp_seconds = 0.0)"
        )
    )
    op.execute(
        sa.text(
            "UPDATE video_explainer_interactions "
            "SET video_timestamp_label = timestamp_label "
            "WHERE video_timestamp_label IS NULL "
            "AND timestamp_label IS NOT NULL"
        )
    )
    op.alter_column(
        "video_explainer_interactions",
        "timestamp_seconds",
        existing_type=sa.Float(),
        nullable=True,
    )
    op.execute(sa.text("UPDATE ai_generated_videos SET scenes = '[]' WHERE scenes IS NULL"))
    op.alter_column(
        "ai_generated_videos",
        "scenes",
        existing_type=sa.JSON(),
        nullable=False,
    )
    for index_name, table_name, columns, unique in REMEDIATION_INDEXES + G7H8_ENSURED_INDEXES:
        op.create_index(index_name, table_name, columns, unique=unique, if_not_exists=True)


def upgrade() -> None:
    if _is_offline():
        _upgrade_offline()
        return

    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    # 1. Preserve & backfill video_explainer_interactions without dropping legacy columns
    if "video_explainer_interactions" in tables:
        vei_cols = {c["name"]: c for c in insp.get_columns("video_explainer_interactions")}
        if "timestamp_seconds" in vei_cols and "video_timestamp_seconds" in vei_cols:
            op.execute(
                sa.text(
                    "UPDATE video_explainer_interactions "
                    "SET video_timestamp_seconds = timestamp_seconds "
                    "WHERE timestamp_seconds IS NOT NULL "
                    "AND timestamp_seconds <> 0.0 "
                    "AND (video_timestamp_seconds IS NULL OR video_timestamp_seconds = 0.0)"
                )
            )
        if "timestamp_label" in vei_cols and "video_timestamp_label" in vei_cols:
            op.execute(
                sa.text(
                    "UPDATE video_explainer_interactions "
                    "SET video_timestamp_label = timestamp_label "
                    "WHERE video_timestamp_label IS NULL "
                    "AND timestamp_label IS NOT NULL"
                )
            )
        if "timestamp_seconds" in vei_cols and vei_cols["timestamp_seconds"].get("nullable") is False:
            if is_sqlite:
                with op.batch_alter_table("video_explainer_interactions") as batch_op:
                    batch_op.alter_column(
                        "timestamp_seconds",
                        existing_type=sa.Float(),
                        nullable=True,
                    )
            else:
                op.alter_column(
                    "video_explainer_interactions",
                    "timestamp_seconds",
                    existing_type=sa.Float(),
                    nullable=True,
                )

    # 2. Backfill NULL ai_generated_videos.scenes to '[]' and enforce nullable=False
    if "ai_generated_videos" in tables:
        aiv_cols = {c["name"]: c for c in insp.get_columns("ai_generated_videos")}
        if "scenes" in aiv_cols:
            op.execute(sa.text("UPDATE ai_generated_videos SET scenes = '[]' WHERE scenes IS NULL"))
            if aiv_cols["scenes"].get("nullable") is not False:
                if is_sqlite:
                    with op.batch_alter_table("ai_generated_videos") as batch_op:
                        batch_op.alter_column(
                            "scenes",
                            existing_type=sa.JSON(),
                            nullable=False,
                        )
                else:
                    op.alter_column(
                        "ai_generated_videos",
                        "scenes",
                        existing_type=sa.JSON(),
                        nullable=False,
                    )

    # Re-inspect after any SQLite batch_alter_table table rebuilds
    insp = sa.inspect(bind)
    index_cache = {}
    col_cache = {}

    for index_name, table_name, columns, unique in REMEDIATION_INDEXES + G7H8_ENSURED_INDEXES:
        if table_name not in tables:
            continue
        if table_name not in index_cache:
            index_cache[table_name] = {idx["name"] for idx in insp.get_indexes(table_name)}
            col_cache[table_name] = {c["name"] for c in insp.get_columns(table_name)}
        if index_name not in index_cache[table_name] and all(col in col_cache[table_name] for col in columns):
            op.create_index(index_name, table_name, columns, unique=unique)
            index_cache[table_name].add(index_name)


def downgrade() -> None:
    """
    Explicit, non-destructive downgrade from h8i9j0k1l2m3 to g7h8i9j0k1l2.

    Reversed:
      - Drops only the 10 remediation indexes newly introduced by h8i9j0k1l2m3 (if present).
      - Relaxes ai_generated_videos.scenes back to nullable=True.

    Safely preserved (intentionally NOT reversed):
      - Backfilled video_timestamp_seconds, video_timestamp_label, and ai_generated_videos.scenes
        '[]' values are kept intact without destructive data loss.
      - Legacy video_explainer_interactions columns remain preserved.
      - video_explainer_interactions.timestamp_seconds remains nullable=True rather than falsely
        restoring NOT NULL, because ORM inserts written while at h8i9j0k1l2m3 leave
        timestamp_seconds NULL and restoring NOT NULL would fail or require fabricating data.
      - Any missing indexes on g7h8i9j0k1l2 tables that were repaired on pre-existing tables are
        preserved because they belong to the g7h8i9j0k1l2 target schema.
    """
    if _is_offline():
        for index_name, table_name, _columns, _unique in reversed(REMEDIATION_INDEXES):
            op.drop_index(index_name, table_name=table_name, if_exists=True)
        op.alter_column(
            "ai_generated_videos",
            "scenes",
            existing_type=sa.JSON(),
            nullable=True,
        )
        return

    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    index_cache = {}
    for index_name, table_name, _columns, _unique in reversed(REMEDIATION_INDEXES):
        if table_name not in tables:
            continue
        if table_name not in index_cache:
            index_cache[table_name] = {idx["name"] for idx in insp.get_indexes(table_name)}
        if index_name in index_cache[table_name]:
            op.drop_index(index_name, table_name=table_name)
            index_cache[table_name].remove(index_name)

    if "ai_generated_videos" in tables:
        aiv_cols = {c["name"]: c for c in insp.get_columns("ai_generated_videos")}
        if "scenes" in aiv_cols and aiv_cols["scenes"].get("nullable") is False:
            if is_sqlite:
                with op.batch_alter_table("ai_generated_videos") as batch_op:
                    batch_op.alter_column(
                        "scenes",
                        existing_type=sa.JSON(),
                        nullable=True,
                    )
            else:
                op.alter_column(
                    "ai_generated_videos",
                    "scenes",
                    existing_type=sa.JSON(),
                    nullable=True,
                )
