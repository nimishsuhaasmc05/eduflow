"""Phase 3 Combined Adaptive Learning Engine and Profiles

Revision ID: 7a8e9f1b2c3d
Revises: 5f5dabde2309
Create Date: 2026-11-24 12:30:00.000000

"""
from typing import Sequence, Union
from alembic import context, op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7a8e9f1b2c3d'
down_revision: Union[str, None] = '5f5dabde2309'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    if context.is_offline_mode():
        is_sqlite = False
        existing_course_cols = []
        existing_module_cols = []
        current_tables = []
    else:
        bind = op.get_bind()
        is_sqlite = bind.dialect.name == "sqlite"
        insp = sa.inspect(bind)

        # -------------------------------------------------------------
        # 1. Course & Module Extensions (Idempotent: check if columns exist)
        # -------------------------------------------------------------
        existing_course_cols = [c["name"] for c in insp.get_columns('courses')]
        existing_module_cols = [c["name"] for c in insp.get_columns('course_modules')]

    if is_sqlite:
        if 'is_premium' not in existing_course_cols:
            with op.batch_alter_table('courses') as batch_op:
                batch_op.add_column(sa.Column('is_premium', sa.Boolean(), server_default='false', nullable=False))
        if 'source_type' not in existing_module_cols:
            with op.batch_alter_table('course_modules') as batch_op:
                batch_op.add_column(sa.Column('source_type', sa.String(), server_default='url', nullable=True))
    else:
        if 'is_premium' not in existing_course_cols:
            op.add_column('courses', sa.Column('is_premium', sa.Boolean(), server_default='false', nullable=False))
        if 'source_type' not in existing_module_cols:
            op.add_column('course_modules', sa.Column('source_type', sa.String(), server_default='url', nullable=True))

    # -------------------------------------------------------------
    # 2. Learner Profile Granular Concept Mastery Columns
    # Check if learner_profiles exists; create it if not present, otherwise add columns
    # -------------------------------------------------------------
    if not context.is_offline_mode():
        current_tables = insp.get_table_names()

    if 'learner_profiles' not in current_tables:
        op.create_table(
            'learner_profiles',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id'), unique=True, nullable=False),
            sa.Column('mastered_topics', sa.JSON(), nullable=True),
            sa.Column('review_topics', sa.JSON(), nullable=True),
            sa.Column('avg_quiz_score', sa.Float(), server_default='85.0'),
            sa.Column('total_quizzes_completed', sa.Integer(), server_default='0'),
            sa.Column('preferred_style', sa.String(), server_default='Visual/Interactive'),
            sa.Column('learning_pace', sa.String(), server_default='Adaptive'),
            sa.Column('preferred_explanation_style', sa.String(), server_default='balanced'),
            sa.Column('concept_mastery', sa.JSON(), nullable=True),
            sa.Column('strong_topics', sa.JSON(), nullable=True),
            sa.Column('weak_topics', sa.JSON(), nullable=True),
            sa.Column('misunderstood_concepts', sa.JSON(), nullable=True),
            sa.Column('learning_difficulties', sa.JSON(), nullable=True),
            sa.Column('revision_required', sa.JSON(), nullable=True),
            sa.Column('adaptation_history', sa.JSON(), nullable=True),
            sa.Column('focus_score_trend', sa.JSON(), nullable=True),
            sa.Column('confusion_trend', sa.JSON(), nullable=True),
            sa.Column('intervention_effectiveness', sa.Float(), server_default='0.90'),
            sa.Column('updated_at', sa.DateTime(), server_default=sa.func.now())
        )
    else:
        profile_columns = [
            ('concept_mastery', sa.JSON(), None),
            ('strong_topics', sa.JSON(), None),
            ('weak_topics', sa.JSON(), None),
            ('misunderstood_concepts', sa.JSON(), None),
            ('preferred_explanation_style', sa.String(), 'balanced'),
            ('learning_difficulties', sa.JSON(), None),
            ('revision_required', sa.JSON(), None),
            ('adaptation_history', sa.JSON(), None),
        ]

        if is_sqlite:
            with op.batch_alter_table('learner_profiles') as batch_op:
                for col_name, col_type, default_val in profile_columns:
                    try:
                        if default_val is not None:
                            batch_op.add_column(sa.Column(col_name, col_type, server_default=default_val, nullable=True))
                        else:
                            batch_op.add_column(sa.Column(col_name, col_type, nullable=True))
                    except Exception:
                        pass
        else:
            for col_name, col_type, default_val in profile_columns:
                try:
                    if default_val is not None:
                        op.add_column('learner_profiles', sa.Column(col_name, col_type, server_default=default_val, nullable=True))
                    else:
                        op.add_column('learner_profiles', sa.Column(col_name, col_type, nullable=True))
                except Exception:
                    pass

    # -------------------------------------------------------------
    # 3. Phase 1: Video Explainer Interactions
    # -------------------------------------------------------------
    if 'video_explainer_interactions' not in current_tables:
        op.create_table(
            'video_explainer_interactions',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('video_url', sa.String(), nullable=True),
            sa.Column('timestamp_seconds', sa.Float(), nullable=False),
            sa.Column('timestamp_label', sa.String(), nullable=True),
            sa.Column('question', sa.Text(), nullable=False),
            sa.Column('answer', sa.Text(), nullable=False),
            sa.Column('simplified_explanation', sa.Text(), nullable=True),
            sa.Column('analogies', sa.JSON(), nullable=True),
            sa.Column('relevant_section_title', sa.String(), nullable=True),
            sa.Column('jump_back_timestamp_seconds', sa.Float(), nullable=True),
            sa.Column('jump_back_label', sa.String(), nullable=True),
            sa.Column('grounding_type', sa.String(), server_default='VIDEO_GROUNDED'),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True)
        )

    # -------------------------------------------------------------
    # 4. Phase 2: AI Generated Videos Studio
    # -------------------------------------------------------------
    if 'ai_generated_videos' not in current_tables:
        op.create_table(
            'ai_generated_videos',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('teacher_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('title', sa.String(), nullable=False),
            sa.Column('topic', sa.String(), nullable=False),
            sa.Column('subject', sa.String(), server_default='Computer Science'),
            sa.Column('difficulty', sa.String(), server_default='Intermediate'),
            sa.Column('description', sa.Text(), nullable=True),
            sa.Column('summary', sa.Text(), nullable=True),
            sa.Column('learning_objectives', sa.JSON(), nullable=True),
            sa.Column('target_duration_seconds', sa.Integer(), server_default='60'),
            sa.Column('script_text', sa.Text(), nullable=True),
            sa.Column('scenes', sa.JSON(), nullable=True),
            sa.Column('knowledge_checks', sa.JSON(), nullable=True),
            sa.Column('total_duration_seconds', sa.Integer(), server_default='60'),
            sa.Column('video_url', sa.String(), nullable=True),
            sa.Column('subtitles_vtt', sa.Text(), nullable=True),
            sa.Column('status', sa.String(), server_default='ready_for_review'),
            sa.Column('rejection_reason', sa.Text(), nullable=True),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True),
            sa.Column('updated_at', sa.DateTime(), nullable=True)
        )

    # -------------------------------------------------------------
    # 5. Multimodal Snapshots & Adaptive Learning Reports
    # -------------------------------------------------------------
    if 'multimodal_snapshots' not in current_tables:
        op.create_table(
            'multimodal_snapshots',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('attention_score', sa.Float(), nullable=True),
            sa.Column('confusion_score', sa.Float(), nullable=True),
            sa.Column('engagement_score', sa.Float(), nullable=True),
            sa.Column('recent_quiz_score', sa.Float(), nullable=True),
            sa.Column('quiz_accuracy_rate', sa.Float(), server_default='0.80'),
            sa.Column('video_pauses_count', sa.Integer(), server_default='0'),
            sa.Column('video_rewinds_count', sa.Integer(), server_default='0'),
            sa.Column('completion_percentage', sa.Float(), server_default='0.0'),
            sa.Column('questions_asked_count', sa.Integer(), server_default='0'),
            sa.Column('composite_mastery_index', sa.Float(), server_default='0.80'),
            sa.Column('cognitive_load_state', sa.String(), server_default='OPTIMAL'),
            sa.Column('adaptive_recommendation', sa.String(), nullable=True),
            sa.Column('radar_metrics', sa.JSON(), nullable=True),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True)
        )

    if 'adaptive_learning_reports' not in current_tables:
        op.create_table(
            'adaptive_learning_reports',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('title', sa.String(), nullable=False),
            sa.Column('executive_summary', sa.Text(), nullable=False),
            sa.Column('strengths', sa.JSON(), nullable=True),
            sa.Column('areas_for_growth', sa.JSON(), nullable=True),
            sa.Column('recommended_actions', sa.JSON(), nullable=True),
            sa.Column('mastery_score', sa.Float(), server_default='85.0'),
            sa.Column('attention_average', sa.Float(), server_default='85.0'),
            sa.Column('quizzes_evaluated', sa.Integer(), server_default='0'),
            sa.Column('inquiries_evaluated', sa.Integer(), server_default='0'),
            sa.Column('full_report_markdown', sa.Text(), nullable=True),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True)
        )

    # -------------------------------------------------------------
    # 6. Phase 3: Fine-grained Learning Signals & Decision Logs
    # -------------------------------------------------------------
    if 'learning_signal_events' not in current_tables:
        op.create_table(
            'learning_signal_events',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('signal_type', sa.String(64), nullable=False, index=True),
            sa.Column('concept', sa.String(256), nullable=True),
            sa.Column('payload', sa.JSON(), nullable=True),
            sa.Column('timestamp_seconds', sa.Float(), nullable=True),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True)
        )

    if 'comprehension_feedback' not in current_tables:
        op.create_table(
            'comprehension_feedback',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('timestamp_seconds', sa.Float(), nullable=True),
            sa.Column('feedback_type', sa.String(32), nullable=False),
            sa.Column('concept', sa.String(256), nullable=True),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True)
        )

    if 'adaptive_decision_logs' not in current_tables:
        op.create_table(
            'adaptive_decision_logs',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=True),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('decision_type', sa.String(64), nullable=False),
            sa.Column('concept', sa.String(256), nullable=True),
            sa.Column('rationale', sa.Text(), nullable=True),
            sa.Column('signals_used', sa.JSON(), nullable=True),
            sa.Column('confidence', sa.Float(), server_default='0.5'),
            sa.Column('recommended_action', sa.Text(), nullable=True),
            sa.Column('created_at', sa.DateTime(), server_default=sa.func.now(), index=True)
        )


def downgrade() -> None:
    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"

    # Only drop tables genuinely introduced in Phase 3 (Combined Adaptive Engine & Reports).
    # DO NOT drop Phase 1 ('video_explainer_interactions') or Phase 2 ('ai_generated_videos') tables.
    for tbl in [
        'adaptive_decision_logs',
        'comprehension_feedback',
        'learning_signal_events',
        'adaptive_learning_reports',
        'multimodal_snapshots'
    ]:
        try:
            op.drop_table(tbl)
        except Exception:
            pass

    # Drop concept mastery columns introduced by Phase 3 in learner_profiles.
    # Preserve Course and Module enhancements (is_premium, source_type) required by Phase 1/Phase 2 video lessons.
    if is_sqlite:
        with op.batch_alter_table('learner_profiles') as batch_op:
            for col in [
                'concept_mastery', 'strong_topics', 'weak_topics',
                'misunderstood_concepts', 'preferred_explanation_style',
                'learning_difficulties', 'revision_required', 'adaptation_history'
            ]:
                try:
                    batch_op.drop_column(col)
                except Exception:
                    pass
    else:
        for col in [
            'concept_mastery', 'strong_topics', 'weak_topics',
            'misunderstood_concepts', 'preferred_explanation_style',
            'learning_difficulties', 'revision_required', 'adaptation_history'
        ]:
            try:
                op.drop_column('learner_profiles', col)
            except Exception:
                pass
