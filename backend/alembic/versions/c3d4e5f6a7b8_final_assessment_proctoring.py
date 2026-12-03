"""Final Assessment Proctoring

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-11-27 11:50:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, None] = 'b2c3d4e5f6a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # 1. Update quiz_attempts table
    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'status' not in attempt_cols:
        op.add_column(
            'quiz_attempts',
            sa.Column('status', sa.String(), nullable=False, server_default=sa.text("'submitted'")),
        )
    if 'started_at' not in attempt_cols:
        op.add_column('quiz_attempts', sa.Column('started_at', sa.DateTime(), nullable=True))
    if 'proctoring_consent_at' not in attempt_cols:
        op.add_column('quiz_attempts', sa.Column('proctoring_consent_at', sa.DateTime(), nullable=True))
    if 'proctoring_technical_status' not in attempt_cols:
        op.add_column('quiz_attempts', sa.Column('proctoring_technical_status', sa.String(), nullable=True))

    # 2. Create proctoring_events table
    existing_tables = insp.get_table_names()
    if 'proctoring_events' not in existing_tables:
        op.create_table(
            'proctoring_events',
            sa.Column('id', sa.Integer(), primary_key=True, nullable=False),
            sa.Column('attempt_id', sa.Integer(), sa.ForeignKey('quiz_attempts.id', ondelete='CASCADE'), nullable=False),
            sa.Column('student_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=False),
            sa.Column('event_type', sa.String(), nullable=False),
            sa.Column('event_timestamp', sa.DateTime(), nullable=False),
            sa.Column('duration_seconds', sa.Float(), nullable=True),
            sa.Column('event_count', sa.Integer(), nullable=False, server_default=sa.text('1')),
            sa.Column('technical_status', sa.String(), nullable=False, server_default=sa.text("'OK'")),
            sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.text('CURRENT_TIMESTAMP')),
        )
        op.create_index('ix_proctoring_events_attempt_id', 'proctoring_events', ['attempt_id'])
        op.create_index('ix_proctoring_events_student_id', 'proctoring_events', ['student_id'])
        op.create_index('ix_proctoring_events_course_id', 'proctoring_events', ['course_id'])
        op.create_index('ix_proctoring_events_event_type', 'proctoring_events', ['event_type'])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    existing_tables = insp.get_table_names()

    if 'proctoring_events' in existing_tables:
        op.drop_index('ix_proctoring_events_event_type', table_name='proctoring_events')
        op.drop_index('ix_proctoring_events_course_id', table_name='proctoring_events')
        op.drop_index('ix_proctoring_events_student_id', table_name='proctoring_events')
        op.drop_index('ix_proctoring_events_attempt_id', table_name='proctoring_events')
        op.drop_table('proctoring_events')

    attempt_cols = [c['name'] for c in insp.get_columns('quiz_attempts')]
    if 'proctoring_technical_status' in attempt_cols:
        op.drop_column('quiz_attempts', 'proctoring_technical_status')
    if 'proctoring_consent_at' in attempt_cols:
        op.drop_column('quiz_attempts', 'proctoring_consent_at')
    if 'started_at' in attempt_cols:
        op.drop_column('quiz_attempts', 'started_at')
    if 'status' in attempt_cols:
        op.drop_column('quiz_attempts', 'status')
