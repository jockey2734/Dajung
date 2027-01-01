"""when the minutes were confirmed, and whether search has them

회의록을 확정한 때와 검색에 들어갔는지 (ADR-048).

Revision ID: 0022
Revises: 0021
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nullable columns only: old code ignores them, so migrate first, then pull.
    # 비어도 되는 칸만 더한다: 옛 코드는 모르고 지나가니 마이그레이션 먼저, 그다음 pull.
    op.add_column(
        "meeting_minutes", sa.Column("finalized_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("meeting_minutes", sa.Column("index_status", sa.String(10), nullable=True))


def downgrade() -> None:
    op.drop_column("meeting_minutes", "index_status")
    op.drop_column("meeting_minutes", "finalized_at")
