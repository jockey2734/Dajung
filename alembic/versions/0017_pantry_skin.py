"""container skin for 찻장 items

찻장 품목의 용기 스킨.

Revision ID: 0017
Revises: 0016
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nullable and additive: old code ignores it; null = the kind's default look.
    # 널 허용 추가형: 옛 코드는 무시하고, null = 종류별 기본 모양.
    op.add_column("pantry_items", sa.Column("skin", sa.String(30), nullable=True))


def downgrade() -> None:
    op.drop_column("pantry_items", "skin")
