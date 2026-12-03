"""Concurrency and Retry Approval Hardening

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-11-27 12:25:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e5f6a7b8c9d0'
down_revision: Union[str, None] = 'd4e5f6a7b8c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    existing_tables = insp.get_table_names()

    # 1. Create proctoring_retry_approvals table
    if 'proctoring_retry_approvals' not in existing_tables:
        op.create_table(
            'proctoring_retry_approvals',
            sa.Column('id', sa.Integer(), primary_key=True, nullable=False),
            sa.Column('approval_token', sa.String(), nullable=False),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=False),
            sa.Column('quiz_id', sa.Integer(), sa.ForeignKey('quizzes.id'), nullable=False),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False),
            sa.Column('approved_by_user_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False),
            sa.Column('reason', sa.Text(), nullable=True),
            sa.Column('status', sa.String(), nullable=False, server_default=sa.text("'AVAILABLE'")),
            sa.Column('consumed_by_attempt_id', sa.Integer(), sa.ForeignKey('quiz_attempts.id'), nullable=True),
            sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
            sa.Column('consumed_at', sa.DateTime(), nullable=True),
            sa.UniqueConstraint('approval_token', name='uq_proctoring_retry_approvals_token'),
            sa.UniqueConstraint('consumed_by_attempt_id', name='uq_proctoring_retry_approvals_attempt'),
        )
        op.create_index('ix_proctoring_retry_approvals_token', 'proctoring_retry_approvals', ['approval_token'])
        op.create_index('ix_proctoring_retry_approvals_course_id', 'proctoring_retry_approvals', ['course_id'])
        op.create_index('ix_proctoring_retry_approvals_quiz_id', 'proctoring_retry_approvals', ['quiz_id'])
        op.create_index('ix_proctoring_retry_approvals_student_id', 'proctoring_retry_approvals', ['student_id'])

        if bind.dialect.name == 'postgresql':
            op.execute(
                "CREATE UNIQUE INDEX uq_retry_approval_available_per_student_quiz "
                "ON proctoring_retry_approvals (student_id, quiz_id) "
                "WHERE status = 'AVAILABLE'"
            )

    # 2. Add retry_approval_id to quiz_attempts
    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'retry_approval_id' not in attempt_cols:
        op.add_column(
            'quiz_attempts',
            sa.Column('retry_approval_id', sa.Integer(), sa.ForeignKey('proctoring_retry_approvals.id'), nullable=True),
        )
        op.create_unique_constraint('uq_quiz_attempts_retry_approval_id', 'quiz_attempts', ['retry_approval_id'])

    # 3. Partial unique index preventing simultaneous in_progress final assessment attempts
    existing_attempt_indexes = [idx['name'] for idx in insp.get_indexes('quiz_attempts')]
    if bind.dialect.name == 'postgresql' and 'uq_quiz_attempts_active_student_quiz' not in existing_attempt_indexes:
        op.execute(
            "CREATE UNIQUE INDEX uq_quiz_attempts_active_student_quiz "
            "ON quiz_attempts (student_id, quiz_id) "
            "WHERE is_final_assessment = true AND status = 'in_progress'"
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    existing_attempt_indexes = [idx['name'] for idx in insp.get_indexes('quiz_attempts')]
    if bind.dialect.name == 'postgresql' and 'uq_quiz_attempts_active_student_quiz' in existing_attempt_indexes:
        op.execute("DROP INDEX IF EXISTS uq_quiz_attempts_active_student_quiz")

    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'retry_approval_id' in attempt_cols:
        op.drop_constraint('uq_quiz_attempts_retry_approval_id', 'quiz_attempts', type_='unique')
        op.drop_column('quiz_attempts', 'retry_approval_id')

    existing_tables = insp.get_table_names()
    if 'proctoring_retry_approvals' in existing_tables:
        if bind.dialect.name == 'postgresql':
            op.execute("DROP INDEX IF EXISTS uq_retry_approval_available_per_student_quiz")
        op.drop_index('ix_proctoring_retry_approvals_student_id', table_name='proctoring_retry_approvals')
        op.drop_index('ix_proctoring_retry_approvals_quiz_id', table_name='proctoring_retry_approvals')
        op.drop_index('ix_proctoring_retry_approvals_course_id', table_name='proctoring_retry_approvals')
        op.drop_index('ix_proctoring_retry_approvals_token', table_name='proctoring_retry_approvals')
        op.drop_table('proctoring_retry_approvals')
