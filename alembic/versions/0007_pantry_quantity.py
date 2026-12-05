"""add pantry item quantity

찻장 항목 수량 추가.

Revision ID: 0007
Revises: 0006
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing items become one pack, so their estimates do not change.
    # 기존 항목은 한 봉지가 되어 추정량이 바뀌지 않는다.
    op.add_column(
        "pantry_items",
        sa.Column("quantity", sa.Integer(), nullable=False, server_default="1"),
    )
    op.create_check_constraint("ck_pantry_items_quantity", "pantry_items", "quantity >= 0")


def downgrade() -> None:
    op.drop_constraint("ck_pantry_items_quantity", "pantry_items", type_="check")
    op.drop_column("pantry_items", "quantity")
