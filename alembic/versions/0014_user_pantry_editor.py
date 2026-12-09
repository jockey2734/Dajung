"""add the per-member pantry edit permission (ADR-034 amendment)

일반 부원별 재고 편집 권한 추가 (ADR-034 개정).

Revision ID: 0014
Revises: 0013
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("can_edit_pantry", sa.Boolean(), nullable=False, server_default="false"),
    )


def downgrade() -> None:
    op.drop_column("users", "can_edit_pantry")
