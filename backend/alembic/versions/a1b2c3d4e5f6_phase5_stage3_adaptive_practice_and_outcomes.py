"""Phase 5 Stage 3 Adaptive Practice and Outcomes

Revision ID: a1b2c3d4e5f6
Revises: 9c0a1b2c3d4e
Create Date: 2026-11-24 17:30:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, None] = '9c0a1b2c3d4e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    current_tables = insp.get_table_names()

    if 'adaptive_practice_sessions' not in current_tables:
        op.create_table(
            'adaptive_practice_sessions',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id', ondelete='CASCADE'), nullable=False),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id', ondelete='SET NULL'), nullable=True),
            sa.Column('concept', sa.String(length=255), nullable=True),
            sa.Column('difficulty', sa.String(length=32), nullable=False, server_default='Medium'),
            sa.Column('num_questions', sa.Integer(), nullable=False, server_default='3'),
            sa.Column('revision_task_id', sa.Integer(), sa.ForeignKey('adaptive_revision_tasks.id', ondelete='SET NULL'), nullable=True),
            sa.Column('status', sa.String(length=32), nullable=False, server_default='generated'),
            sa.Column('score_percentage', sa.Float(), nullable=True),
            sa.Column('correct_answers', sa.Integer(), nullable=True),
            sa.Column('total_questions', sa.Integer(), nullable=True),
            sa.Column('questions_data', sa.JSON(), nullable=False),
            sa.Column('submitted_answers', sa.JSON(), nullable=True),
            sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
            sa.Column('completed_at', sa.DateTime(), nullable=True)
        )
        op.create_index('ix_adaptive_practice_sessions_student_id', 'adaptive_practice_sessions', ['student_id'])
        op.create_index('ix_adaptive_practice_sessions_course_id', 'adaptive_practice_sessions', ['course_id'])
        op.create_index('ix_adaptive_practice_sessions_concept', 'adaptive_practice_sessions', ['concept'])
        op.create_index('ix_adaptive_practice_sessions_status', 'adaptive_practice_sessions', ['status'])
        op.create_index('ix_practice_student_course', 'adaptive_practice_sessions', ['student_id', 'course_id'])
        op.create_index('ix_practice_student_status', 'adaptive_practice_sessions', ['student_id', 'status'])

    if 'student_question_history' not in current_tables:
        op.create_table(
            'student_question_history',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id', ondelete='CASCADE'), nullable=False),
            sa.Column('concept', sa.String(length=255), nullable=False),
            sa.Column('question_hash', sa.String(length=64), nullable=False),
            sa.Column('practice_session_id', sa.Integer(), sa.ForeignKey('adaptive_practice_sessions.id', ondelete='CASCADE'), nullable=True),
            sa.Column('is_correct', sa.Boolean(), nullable=True),
            sa.Column('difficulty', sa.String(length=32), nullable=False, server_default='Medium'),
            sa.Column('attempted_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP'))
        )
        op.create_index('ix_student_question_history_student_id', 'student_question_history', ['student_id'])
        op.create_index('ix_student_question_history_course_id', 'student_question_history', ['course_id'])
        op.create_index('ix_student_question_history_concept', 'student_question_history', ['concept'])
        op.create_index('ix_student_question_history_question_hash', 'student_question_history', ['question_hash'])
        op.create_index('ix_sqh_student_course_hash', 'student_question_history', ['student_id', 'course_id', 'question_hash'])
        op.create_index('ix_sqh_student_concept', 'student_question_history', ['student_id', 'concept'])

    if 'intervention_outcome_evaluations' not in current_tables:
        op.create_table(
            'intervention_outcome_evaluations',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id', ondelete='CASCADE'), nullable=False),
            sa.Column('concept', sa.String(length=255), nullable=False),
            sa.Column('intervention_type', sa.String(length=64), nullable=False),
            sa.Column('revision_task_id', sa.Integer(), sa.ForeignKey('adaptive_revision_tasks.id', ondelete='SET NULL'), nullable=True),
            sa.Column('practice_session_id', sa.Integer(), sa.ForeignKey('adaptive_practice_sessions.id', ondelete='SET NULL'), nullable=True),
            sa.Column('pre_score', sa.Float(), nullable=True),
            sa.Column('post_score', sa.Float(), nullable=True),
            sa.Column('score_delta', sa.Float(), nullable=True),
            sa.Column('pre_mastery', sa.Float(), nullable=True),
            sa.Column('post_mastery', sa.Float(), nullable=True),
            sa.Column('mastery_delta', sa.Float(), nullable=True),
            sa.Column('attempts_count', sa.Integer(), nullable=False, server_default='1'),
            sa.Column('target_met', sa.Boolean(), nullable=False, server_default=sa.text('false')),
            sa.Column('outcome_summary', sa.Text(), nullable=False),
            sa.Column('evaluated_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP'))
        )
        op.create_index('ix_intervention_outcome_evaluations_student_id', 'intervention_outcome_evaluations', ['student_id'])
        op.create_index('ix_intervention_outcome_evaluations_course_id', 'intervention_outcome_evaluations', ['course_id'])
        op.create_index('ix_intervention_outcome_evaluations_concept', 'intervention_outcome_evaluations', ['concept'])
        op.create_index('ix_ioe_student_concept', 'intervention_outcome_evaluations', ['student_id', 'concept'])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    current_tables = insp.get_table_names()

    if 'intervention_outcome_evaluations' in current_tables:
        op.drop_table('intervention_outcome_evaluations')
    if 'student_question_history' in current_tables:
        op.drop_table('student_question_history')
    if 'adaptive_practice_sessions' in current_tables:
        op.drop_table('adaptive_practice_sessions')
