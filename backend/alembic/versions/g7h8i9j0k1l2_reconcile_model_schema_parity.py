"""reconcile_model_schema_parity

Revision ID: g7h8i9j0k1l2
Revises: f6a7b8c9d0e1
Create Date: 2026-11-27 20:38:00.000000
"""
from typing import Sequence, Union
from alembic import context, op
import sqlalchemy as sa


revision: str = "g7h8i9j0k1l2"
down_revision: Union[str, Sequence[str], None] = "f6a7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_tables_and_cols():
    if context.is_offline_mode():
        return False, set(), {}
    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())
    cols_map = {}
    for tbl in ["users", "courses", "course_modules", "ai_generated_videos", "video_explainer_interactions"]:
        if tbl in tables:
            cols_map[tbl] = {c["name"] for c in insp.get_columns(tbl)}
    return is_sqlite, tables, cols_map


def _add_col_if_missing(table: str, col: sa.Column, existing_cols: set, is_sqlite: bool) -> None:
    if col.name in existing_cols:
        return
    if is_sqlite:
        with op.batch_alter_table(table) as batch_op:
            batch_op.add_column(col)
    else:
        op.add_column(table, col)


def upgrade() -> None:
    is_sqlite, tables, cols_map = _existing_tables_and_cols()

    # 1. Reconcile missing columns on previously created core tables
    _add_col_if_missing("users", sa.Column("is_verified", sa.Boolean(), server_default=sa.text("false"), nullable=False), cols_map.get("users", set()), is_sqlite)
    _add_col_if_missing("users", sa.Column("verification_token_hash", sa.String(), nullable=True), cols_map.get("users", set()), is_sqlite)
    _add_col_if_missing("users", sa.Column("verification_token_expires_at", sa.DateTime(), nullable=True), cols_map.get("users", set()), is_sqlite)
    _add_col_if_missing("users", sa.Column("verification_sent_at", sa.DateTime(), nullable=True), cols_map.get("users", set()), is_sqlite)
    _add_col_if_missing("users", sa.Column("avatar_url", sa.String(), nullable=True), cols_map.get("users", set()), is_sqlite)

    _add_col_if_missing("courses", sa.Column("status", sa.String(), server_default="published", nullable=True), cols_map.get("courses", set()), is_sqlite)
    _add_col_if_missing("courses", sa.Column("learning_objectives", sa.Text(), nullable=True), cols_map.get("courses", set()), is_sqlite)
    _add_col_if_missing("courses", sa.Column("duration_hours", sa.Float(), server_default="5.0", nullable=True), cols_map.get("courses", set()), is_sqlite)
    _add_col_if_missing("courses", sa.Column("rating", sa.Float(), server_default="4.8", nullable=True), cols_map.get("courses", set()), is_sqlite)

    _add_col_if_missing("course_modules", sa.Column("description", sa.Text(), nullable=True), cols_map.get("course_modules", set()), is_sqlite)

    _add_col_if_missing("ai_generated_videos", sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True), cols_map.get("ai_generated_videos", set()), is_sqlite)

    _add_col_if_missing("video_explainer_interactions", sa.Column("video_timestamp_seconds", sa.Float(), server_default="0.0", nullable=False), cols_map.get("video_explainer_interactions", set()), is_sqlite)
    _add_col_if_missing("video_explainer_interactions", sa.Column("video_timestamp_label", sa.String(), nullable=True), cols_map.get("video_explainer_interactions", set()), is_sqlite)
    _add_col_if_missing("video_explainer_interactions", sa.Column("grounded_transcript_segment", sa.Text(), nullable=True), cols_map.get("video_explainer_interactions", set()), is_sqlite)
    _add_col_if_missing("video_explainer_interactions", sa.Column("resolved_confusion", sa.Boolean(), server_default=sa.text("true"), nullable=True), cols_map.get("video_explainer_interactions", set()), is_sqlite)

    # 2. Reconcile tables missing from historical migrations
    if "certificates" not in tables:
        op.create_table(
            "certificates",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=False),
            sa.Column("certificate_code", sa.String(), nullable=False, unique=True),
            sa.Column("issued_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_certificates_id", "certificates", ["id"], unique=False)

    if "activity_events" not in tables:
        op.create_table(
            "activity_events",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=True),
            sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True),
            sa.Column("event_type", sa.String(), nullable=False),
            sa.Column("title", sa.String(), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("xp_earned", sa.Integer(), server_default="0", nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_activity_events_id", "activity_events", ["id"], unique=False)
        op.create_index("ix_activity_events_student_id", "activity_events", ["student_id"], unique=False)
        op.create_index("ix_activity_events_event_type", "activity_events", ["event_type"], unique=False)
        op.create_index("ix_activity_events_created_at", "activity_events", ["created_at"], unique=False)

    if "intervention_logs" not in tables:
        op.create_table(
            "intervention_logs",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=True),
            sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True),
            sa.Column("intervention_id", sa.String(), nullable=False, unique=True),
            sa.Column("intervention_type", sa.String(), nullable=False),
            sa.Column("escalation_level", sa.Integer(), server_default="1", nullable=True),
            sa.Column("pre_state", sa.String(), nullable=False),
            sa.Column("pre_attention", sa.Float(), nullable=True),
            sa.Column("pre_confusion", sa.Float(), nullable=True),
            sa.Column("pre_engagement", sa.Float(), nullable=True),
            sa.Column("post_state", sa.String(), nullable=True),
            sa.Column("post_attention", sa.Float(), nullable=True),
            sa.Column("post_confusion", sa.Float(), nullable=True),
            sa.Column("post_engagement", sa.Float(), nullable=True),
            sa.Column("quiz_score", sa.Float(), nullable=True),
            sa.Column("success", sa.Boolean(), nullable=True),
            sa.Column("dismissed", sa.Boolean(), server_default=sa.text("false"), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
            sa.Column("resolved_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_intervention_logs_id", "intervention_logs", ["id"], unique=False)
        op.create_index("ix_intervention_logs_student_id", "intervention_logs", ["student_id"], unique=False)
        op.create_index("ix_intervention_logs_intervention_id", "intervention_logs", ["intervention_id"], unique=True)

    if "live_classes" not in tables:
        op.create_table(
            "live_classes",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("teacher_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=True),
            sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True),
            sa.Column("title", sa.String(), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("class_code", sa.String(length=20), nullable=False, unique=True),
            sa.Column("join_token", sa.String(length=64), nullable=False, unique=True),
            sa.Column("scheduled_at", sa.DateTime(), nullable=True),
            sa.Column("started_at", sa.DateTime(), nullable=True),
            sa.Column("ended_at", sa.DateTime(), nullable=True),
            sa.Column("status", sa.String(length=20), nullable=True),
            sa.Column("zoom_meeting_id", sa.String(length=50), nullable=True),
            sa.Column("zoom_passcode", sa.String(length=20), nullable=True),
            sa.Column("zoom_join_url", sa.String(length=255), nullable=True),
            sa.Column("zoom_start_url", sa.String(length=255), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_live_classes_id", "live_classes", ["id"], unique=False)
        op.create_index("ix_live_classes_class_code", "live_classes", ["class_code"], unique=True)
        op.create_index("ix_live_classes_join_token", "live_classes", ["join_token"], unique=True)

    if "live_class_participants" not in tables:
        op.create_table(
            "live_class_participants",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("live_classes.id"), nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("joined_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
            sa.Column("left_at", sa.DateTime(), nullable=True),
            sa.Column("attendance_duration_seconds", sa.Float(), server_default="0.0", nullable=True),
            sa.Column("connection_status", sa.String(length=20), nullable=True),
        )
        op.create_index("ix_live_class_participants_id", "live_class_participants", ["id"], unique=False)

    if "class_engagement_samples" not in tables:
        op.create_table(
            "class_engagement_samples",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("live_classes.id"), nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("timestamp_seconds", sa.Float(), nullable=True),
            sa.Column("focus_score", sa.Float(), nullable=True),
            sa.Column("confusion_score", sa.Float(), nullable=True),
            sa.Column("distraction_score", sa.Float(), nullable=True),
            sa.Column("cognitive_load_score", sa.Float(), nullable=True),
            sa.Column("engagement_score", sa.Float(), nullable=True),
            sa.Column("primary_state", sa.String(length=30), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_class_engagement_samples_id", "class_engagement_samples", ["id"], unique=False)

    if "class_events" not in tables:
        op.create_table(
            "class_events",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("live_classes.id"), nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("event_type", sa.String(length=50), nullable=False),
            sa.Column("metadata_json", sa.JSON(), nullable=True),
            sa.Column("timestamp", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_class_events_id", "class_events", ["id"], unique=False)

    if "class_quizzes" not in tables:
        op.create_table(
            "class_quizzes",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("live_classes.id"), nullable=False),
            sa.Column("topic", sa.String(length=255), nullable=False),
            sa.Column("difficulty", sa.String(length=20), nullable=True),
            sa.Column("questions_json", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_class_quizzes_id", "class_quizzes", ["id"], unique=False)

    if "class_quiz_attempts" not in tables:
        op.create_table(
            "class_quiz_attempts",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("quiz_id", sa.Integer(), sa.ForeignKey("class_quizzes.id"), nullable=False),
            sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("score_percentage", sa.Float(), nullable=True),
            sa.Column("answers_json", sa.JSON(), nullable=True),
            sa.Column("submitted_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_class_quiz_attempts_id", "class_quiz_attempts", ["id"], unique=False)

    if "class_reports" not in tables:
        op.create_table(
            "class_reports",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("class_id", sa.Integer(), sa.ForeignKey("live_classes.id"), nullable=False, unique=True),
            sa.Column("summary", sa.Text(), nullable=False),
            sa.Column("total_enrolled", sa.Integer(), nullable=True),
            sa.Column("attended_count", sa.Integer(), nullable=True),
            sa.Column("average_attendance_pct", sa.Float(), nullable=True),
            sa.Column("average_engagement", sa.Float(), nullable=True),
            sa.Column("average_focus", sa.Float(), nullable=True),
            sa.Column("average_confusion", sa.Float(), nullable=True),
            sa.Column("average_distraction", sa.Float(), nullable=True),
            sa.Column("average_cognitive_load", sa.Float(), nullable=True),
            sa.Column("topic_analysis_json", sa.JSON(), nullable=True),
            sa.Column("difficult_sections_json", sa.JSON(), nullable=True),
            sa.Column("quiz_performance_json", sa.JSON(), nullable=True),
            sa.Column("ai_recommendations_json", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_class_reports_id", "class_reports", ["id"], unique=False)

    if "rag_chunks" not in tables:
        op.create_table(
            "rag_chunks",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=False),
            sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True),
            sa.Column("chunk_text", sa.Text(), nullable=False),
            sa.Column("chunk_index", sa.Integer(), nullable=True),
            sa.Column("source_type", sa.String(), nullable=True),
            sa.Column("metadata_json", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
        )
        op.create_index("ix_rag_chunks_id", "rag_chunks", ["id"], unique=False)
        op.create_index("ix_rag_chunks_course_id", "rag_chunks", ["course_id"], unique=False)
        op.create_index("ix_rag_chunks_module_id", "rag_chunks", ["module_id"], unique=False)

    if "video_knowledge" not in tables:
        op.create_table(
            "video_knowledge",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("video_id", sa.String(), nullable=True),
            sa.Column("video_url", sa.String(), nullable=False),
            sa.Column("course_id", sa.Integer(), sa.ForeignKey("courses.id"), nullable=True),
            sa.Column("module_id", sa.Integer(), sa.ForeignKey("course_modules.id"), nullable=True),
            sa.Column("title", sa.String(), nullable=True),
            sa.Column("detected_topic", sa.String(), nullable=False),
            sa.Column("topic", sa.String(), nullable=True),
            sa.Column("subject", sa.String(), nullable=True),
            sa.Column("summary", sa.Text(), nullable=True),
            sa.Column("learning_objectives", sa.Text(), nullable=True),
            sa.Column("concepts", sa.JSON(), nullable=True),
            sa.Column("definitions", sa.JSON(), nullable=True),
            sa.Column("important_points", sa.JSON(), nullable=True),
            sa.Column("examples", sa.JSON(), nullable=True),
            sa.Column("procedures", sa.JSON(), nullable=True),
            sa.Column("formulas", sa.JSON(), nullable=True),
            sa.Column("timestamps", sa.JSON(), nullable=True),
            sa.Column("transcript", sa.Text(), nullable=True),
            sa.Column("source_type", sa.String(), nullable=True),
            sa.Column("confidence", sa.Float(), nullable=True),
            sa.Column("analysis_model", sa.String(), nullable=True),
            sa.Column("analysis_version", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True),
            sa.Column("updated_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_video_knowledge_id", "video_knowledge", ["id"], unique=False)
        op.create_index("ix_video_knowledge_video_id", "video_knowledge", ["video_id"], unique=False)
        op.create_index("ix_video_knowledge_video_url", "video_knowledge", ["video_url"], unique=False)


def downgrade() -> None:
    pass
