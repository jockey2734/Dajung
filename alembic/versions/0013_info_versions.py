"""add the current-info version table (ADR-035)

현재 정보 판 테이블 추가 (ADR-035).

Revision ID: 0013
Revises: 0012
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "info_versions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("sections", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("restored_from", sa.Uuid(), sa.ForeignKey("info_versions.id"), nullable=True),
        sa.Column("index_status", sa.String(10), nullable=False, server_default="pending"),
        sa.Column("indexed_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("seq", name="uq_info_versions_seq"),
        sa.CheckConstraint(
            "index_status IN ('pending', 'done', 'failed')", name="ck_info_versions_index_status"
        ),
    )


def downgrade() -> None:
    op.drop_table("info_versions")
