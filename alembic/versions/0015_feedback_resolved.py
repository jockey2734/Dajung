"""track which 👎 feedback the operator has dealt with

운영자가 처리한 👎 피드백을 기록한다.

Revision ID: 0015
Revises: 0014
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("feedbacks", sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "feedbacks",
        sa.Column(
            "resolved_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_feedbacks_resolved_by"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_constraint("fk_feedbacks_resolved_by", "feedbacks", type_="foreignkey")
    op.drop_column("feedbacks", "resolved_by")
    op.drop_column("feedbacks", "resolved_at")
