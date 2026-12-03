"""Phase 5 Stage 1 Course Concept Prerequisites

Revision ID: 8b9f0a1c2d3e
Revises: 7a8e9f1b2c3d
Create Date: 2026-11-24 16:30:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '8b9f0a1c2d3e'
down_revision: Union[str, None] = '7a8e9f1b2c3d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    current_tables = insp.get_table_names()

    if 'course_concept_prerequisites' not in current_tables:
        op.create_table(
            'course_concept_prerequisites',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('course_id', sa.Integer(), sa.ForeignKey('courses.id'), nullable=False),
            sa.Column('concept', sa.String(length=256), nullable=False),
            sa.Column('prerequisite_concept', sa.String(length=256), nullable=False),
            sa.Column('module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('prerequisite_module_id', sa.Integer(), sa.ForeignKey('course_modules.id'), nullable=True),
            sa.Column('created_at', sa.DateTime(), nullable=True),
            sa.UniqueConstraint('course_id', 'concept', 'prerequisite_concept', name='uq_course_concept_prerequisite'),
            sa.CheckConstraint('concept != prerequisite_concept', name='chk_no_self_prerequisite')
        )
        op.create_index('ix_course_concept_prerequisites_course_id', 'course_concept_prerequisites', ['course_id'])
        op.create_index('ix_course_concept_prerequisites_concept', 'course_concept_prerequisites', ['concept'])
        op.create_index('ix_course_concept_prerequisites_prereq_concept', 'course_concept_prerequisites', ['prerequisite_concept'])
        op.create_index('ix_course_concept_prerequisites_module_id', 'course_concept_prerequisites', ['module_id'])
        op.create_index('ix_course_concept_prerequisites_prereq_mod_id', 'course_concept_prerequisites', ['prerequisite_module_id'])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    current_tables = insp.get_table_names()

    if 'course_concept_prerequisites' in current_tables:
        op.drop_table('course_concept_prerequisites')
