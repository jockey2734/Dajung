"""찻장 change history

찻장 변경 기록.

Revision ID: 0018
Revises: 0017
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # A new table only: old code never reads or writes it, so migrate first, then pull.
    # 새 테이블만 만든다: 옛 코드는 읽지도 쓰지도 않으니 마이그레이션 먼저, 그다음 pull.
    op.create_table(
        "pantry_changes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        # No foreign key: history outlives a deleted item (운하 2026-12-18).
        # 외래 키 없음: 품목을 지워도 기록은 남는다 (운하 2026-12-18).
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("item_name", sa.Text(), nullable=False),
        sa.Column("action", sa.String(10), nullable=False),
        sa.Column(
            "changes",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "changed_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_pantry_changes_changed_by"),
            nullable=False,
        ),
        sa.Column(
            "changed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "action IN ('create', 'update', 'delete')", name="ck_pantry_changes_action"
        ),
    )
    op.create_index("ix_pantry_changes_item_id", "pantry_changes", ["item_id"])


def downgrade() -> None:
    op.drop_index("ix_pantry_changes_item_id", table_name="pantry_changes")
    op.drop_table("pantry_changes")
