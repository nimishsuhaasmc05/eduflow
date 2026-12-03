"""Phase 5 Stage 2 Adaptive Revision Tasks

Revision ID: 9c0a1b2c3d4e
Revises: 8b9f0a1c2d3e
Create Date: 2026-11-24 17:15:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9c0a1b2c3d4e'
down_revision: Union[str, None] = '8b9f0a1c2d3e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    current_tables = insp.get_table_names()

    if 'adaptive_revision_tasks' not in current_tables:
        op.create_table(
            'adaptive_revision_tasks',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id', ondelete='CASCADE'), nullable=False),
            sa.Column('concept', sa.String(length=255), nullable=False),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id', ondelete='SET NULL'), nullable=True),
            sa.Column('priority', sa.String(length=32), nullable=False, server_default='medium'),
            sa.Column('scheduled_date', sa.DateTime(), nullable=False),
            sa.Column('status', sa.String(length=32), nullable=False, server_default='pending'),
            sa.Column('sequence_number', sa.Integer(), nullable=False, server_default='1'),
            sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
            sa.Column('completed_at', sa.DateTime(), nullable=True),
            sa.Column('reassessment_quiz_id', sa.Integer(), sa.ForeignKey('quizzes.id', ondelete='SET NULL'), nullable=True),
            sa.Column('reassessment_required', sa.Boolean(), nullable=False, server_default=sa.text('true')),
            sa.Column('reassessment_score', sa.Float(), nullable=True),
            sa.Column('reassessment_completed_at', sa.DateTime(), nullable=True),
            sa.Column('reason', sa.Text(), nullable=True),
            sa.Column('suggested_activity', sa.Text(), nullable=True)
        )
        op.create_index('ix_adaptive_revision_tasks_student_id', 'adaptive_revision_tasks', ['student_id'])
        op.create_index('ix_adaptive_revision_tasks_course_id', 'adaptive_revision_tasks', ['course_id'])
        op.create_index('ix_adaptive_revision_tasks_concept', 'adaptive_revision_tasks', ['concept'])
        op.create_index('ix_adaptive_revision_tasks_scheduled_date', 'adaptive_revision_tasks', ['scheduled_date'])
        op.create_index('ix_adaptive_revision_tasks_status', 'adaptive_revision_tasks', ['status'])
        op.create_index('ix_revision_student_course_concept', 'adaptive_revision_tasks', ['student_id', 'course_id', 'concept'])
        op.create_index('ix_revision_status_scheduled', 'adaptive_revision_tasks', ['status', 'scheduled_date'])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    current_tables = insp.get_table_names()

    if 'adaptive_revision_tasks' in current_tables:
        op.drop_table('adaptive_revision_tasks')
