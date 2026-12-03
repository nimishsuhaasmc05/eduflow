"""Mandatory Final Course Assessment

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-11-25 17:15:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # 1. Update quizzes table
    quiz_cols = [c['name'] for c in insp.get_columns('quizzes')]
    if 'is_final_assessment' not in quiz_cols:
        op.add_column('quizzes', sa.Column('is_final_assessment', sa.Boolean(), nullable=False, server_default=sa.text('false')))
    if 'passing_score_percentage' not in quiz_cols:
        op.add_column('quizzes', sa.Column('passing_score_percentage', sa.Float(), nullable=False, server_default=sa.text('70.0')))
    if 'max_retakes' not in quiz_cols:
        op.add_column('quizzes', sa.Column('max_retakes', sa.Integer(), nullable=True))
    if 'time_limit_minutes' not in quiz_cols:
        op.add_column('quizzes', sa.Column('time_limit_minutes', sa.Integer(), nullable=True))

    # 2. Update enrollments table
    enrollment_cols = [c['name'] for c in insp.get_columns('enrollments')]
    if 'final_assessment_passed' not in enrollment_cols:
        op.add_column('enrollments', sa.Column('final_assessment_passed', sa.Boolean(), nullable=False, server_default=sa.text('false')))
    if 'final_assessment_score' not in enrollment_cols:
        op.add_column('enrollments', sa.Column('final_assessment_score', sa.Float(), nullable=True))
    if 'final_assessment_attempt_count' not in enrollment_cols:
        op.add_column('enrollments', sa.Column('final_assessment_attempt_count', sa.Integer(), nullable=False, server_default=sa.text('0')))

    # 3. Update quiz_attempts table
    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'is_final_assessment' not in attempt_cols:
        op.add_column('quiz_attempts', sa.Column('is_final_assessment', sa.Boolean(), nullable=False, server_default=sa.text('false')))


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # Revert quiz_attempts
    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'is_final_assessment' in attempt_cols:
        op.drop_column('quiz_attempts', 'is_final_assessment')

    # Revert enrollments
    enrollment_cols = [c['name'] for c in insp.get_columns('enrollments')]
    if 'final_assessment_attempt_count' in enrollment_cols:
        op.drop_column('enrollments', 'final_assessment_attempt_count')
    if 'final_assessment_score' in enrollment_cols:
        op.drop_column('enrollments', 'final_assessment_score')
    if 'final_assessment_passed' in enrollment_cols:
        op.drop_column('enrollments', 'final_assessment_passed')

    # Revert quizzes
    quiz_cols = [c['name'] for c in insp.get_columns('quizzes')]
    if 'time_limit_minutes' in quiz_cols:
        op.drop_column('quizzes', 'time_limit_minutes')
    if 'max_retakes' in quiz_cols:
        op.drop_column('quizzes', 'max_retakes')
    if 'passing_score_percentage' in quiz_cols:
        op.drop_column('quizzes', 'passing_score_percentage')
    if 'is_final_assessment' in quiz_cols:
        op.drop_column('quizzes', 'is_final_assessment')
