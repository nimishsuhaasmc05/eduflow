"""Proctoring Security Remediation

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-11-27 12:05:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, None] = 'c3d4e5f6a7b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # 1. quizzes: proctoring_required (preserve False on existing assessments) + config_version
    quiz_cols = [c['name'] for c in insp.get_columns('quizzes')]
    if 'proctoring_required' not in quiz_cols:
        op.add_column(
            'quizzes',
            sa.Column('proctoring_required', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        )
    if 'config_version' not in quiz_cols:
        op.add_column(
            'quizzes',
            sa.Column('config_version', sa.Integer(), nullable=False, server_default=sa.text('1')),
        )

    # 2. quiz_attempts: quiz_config_version + abandon_reason
    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'quiz_config_version' not in attempt_cols:
        op.add_column('quiz_attempts', sa.Column('quiz_config_version', sa.Integer(), nullable=True))
    if 'abandon_reason' not in attempt_cols:
        op.add_column('quiz_attempts', sa.Column('abandon_reason', sa.String(), nullable=True))

    # 3. enrollments: proctoring_review_approved_at
    enrollment_cols = [c['name'] for c in insp.get_columns('enrollments')]
    if 'proctoring_review_approved_at' not in enrollment_cols:
        op.add_column('enrollments', sa.Column('proctoring_review_approved_at', sa.DateTime(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    enrollment_cols = [c['name'] for c in insp.get_columns('enrollments')]
    if 'proctoring_review_approved_at' in enrollment_cols:
        op.drop_column('enrollments', 'proctoring_review_approved_at')

    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'abandon_reason' in attempt_cols:
        op.drop_column('quiz_attempts', 'abandon_reason')
    if 'quiz_config_version' in attempt_cols:
        op.drop_column('quiz_attempts', 'quiz_config_version')

    quiz_cols = [c['name'] for c in insp.get_columns('quizzes')]
    if 'config_version' in quiz_cols:
        op.drop_column('quizzes', 'config_version')
    if 'proctoring_required' in quiz_cols:
        op.drop_column('quizzes', 'proctoring_required')
