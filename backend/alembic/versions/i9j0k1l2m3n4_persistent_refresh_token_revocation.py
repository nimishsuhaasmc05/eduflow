"""persistent_refresh_token_revocation

Revision ID: i9j0k1l2m3n4
Revises: h8i9j0k1l2m3
Create Date: 2026-11-28 15:00:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "i9j0k1l2m3n4"
down_revision: Union[str, Sequence[str], None] = "h8i9j0k1l2m3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "revoked_refresh_tokens" not in existing_tables:
        op.create_table(
            "revoked_refresh_tokens",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("jti", sa.String(length=128), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
            sa.Column("expires_at_ts", sa.Float(), nullable=False),
            sa.Column("revoked_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_revoked_refresh_tokens_id", "revoked_refresh_tokens", ["id"], unique=False)
        op.create_index("ix_revoked_refresh_tokens_jti", "revoked_refresh_tokens", ["jti"], unique=True)
        op.create_index("ix_revoked_refresh_tokens_user_id", "revoked_refresh_tokens", ["user_id"], unique=False)
        op.create_index("ix_revoked_refresh_tokens_expires_at_ts", "revoked_refresh_tokens", ["expires_at_ts"], unique=False)

    if "revoked_user_sessions" not in existing_tables:
        op.create_table(
            "revoked_user_sessions",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("revoked_before_ts", sa.Float(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_revoked_user_sessions_id", "revoked_user_sessions", ["id"], unique=False)
        op.create_index("ix_revoked_user_sessions_user_id", "revoked_user_sessions", ["user_id"], unique=True)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "revoked_user_sessions" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("revoked_user_sessions")}
        for idx_name in ("ix_revoked_user_sessions_user_id", "ix_revoked_user_sessions_id"):
            if idx_name in existing_indexes:
                op.drop_index(idx_name, table_name="revoked_user_sessions")
        op.drop_table("revoked_user_sessions")

    if "revoked_refresh_tokens" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("revoked_refresh_tokens")}
        for idx_name in (
            "ix_revoked_refresh_tokens_expires_at_ts",
            "ix_revoked_refresh_tokens_user_id",
            "ix_revoked_refresh_tokens_jti",
            "ix_revoked_refresh_tokens_id",
        ):
            if idx_name in existing_indexes:
                op.drop_index(idx_name, table_name="revoked_refresh_tokens")
        op.drop_table("revoked_refresh_tokens")
