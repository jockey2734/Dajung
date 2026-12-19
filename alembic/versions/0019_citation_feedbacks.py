"""citation feedback marks

근거 하나 “안 맞아요” 표시.

Revision ID: 0019
Revises: 0018
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # A new table only: old code never reads or writes it, so migrate first, then pull.
    # 새 테이블만 만든다: 옛 코드는 읽지도 쓰지도 않으니 마이그레이션 먼저, 그다음 pull.
    op.create_table(
        "citation_feedbacks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "message_id",
            sa.Uuid(),
            sa.ForeignKey("messages.id", name="fk_citation_feedbacks_message_id"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_citation_feedbacks_user_id"),
            nullable=False,
        ),
        sa.Column("marker", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("marker > 0", name="ck_citation_feedbacks_marker"),
        sa.UniqueConstraint(
            "message_id", "user_id", "marker", name="uq_citation_feedbacks_message_user_marker"
        ),
    )


def downgrade() -> None:
    op.drop_table("citation_feedbacks")
