"""add per-account quota controls and the club-wide quota switch

계정별 한도 조절과 동아리 전체 한도 스위치 추가.

Revision ID: 0012
Revises: 0011
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("quota_unlimited", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("users", sa.Column("daily_limit_override", sa.Integer(), nullable=True))
    op.add_column("users", sa.Column("quota_reset_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_users_daily_limit_override",
        "users",
        "daily_limit_override IS NULL OR daily_limit_override BETWEEN 1 AND 999",
    )
    op.create_table(
        "quota_settings",
        sa.Column("id", sa.Integer(), primary_key=True, server_default="1"),
        sa.Column("limits_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("reset_all_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("id = 1", name="ck_quota_settings_single_row"),
    )


def downgrade() -> None:
    op.drop_table("quota_settings")
    op.drop_constraint("ck_users_daily_limit_override", "users", type_="check")
    op.drop_column("users", "quota_reset_at")
    op.drop_column("users", "daily_limit_override")
    op.drop_column("users", "quota_unlimited")
