"""add user nickname and memory switch

사용자 별명과 메모리 스위치 추가.

Revision ID: 0008
Revises: 0007
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("nickname", sa.String(length=30), nullable=True))
    # Existing accounts keep using their memory, as before.
    # 기존 계정은 지금처럼 메모리를 쓴다.
    op.add_column(
        "users",
        sa.Column("memory_enabled", sa.Boolean(), nullable=False, server_default="true"),
    )


def downgrade() -> None:
    op.drop_column("users", "memory_enabled")
    op.drop_column("users", "nickname")
