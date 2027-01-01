"""meeting minutes

회의록 (ADR-048).

Revision ID: 0021
Revises: 0020
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # A new table only: old code never reads or writes it, so migrate first, then pull.
    # 새 테이블만 만든다: 옛 코드는 읽지도 쓰지도 않으니 마이그레이션 먼저, 그다음 pull.
    op.create_table(
        "meeting_minutes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("meeting_date", sa.Date(), nullable=False),
        sa.Column("semester", sa.String(7), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("title", sa.String(100), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("attendee_count", sa.Integer(), nullable=False),
        sa.Column("todo_total", sa.Integer(), nullable=False),
        sa.Column("todo_done", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "created_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_meeting_minutes_created_by"),
            nullable=False,
        ),
        sa.Column(
            "updated_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_meeting_minutes_updated_by"),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "kind IN ('regular', 'urgent', 'other')", name="ck_meeting_minutes_kind"
        ),
        sa.CheckConstraint("status IN ('draft', 'final')", name="ck_meeting_minutes_status"),
    )
    op.create_index("ix_meeting_minutes_meeting_date", "meeting_minutes", ["meeting_date"])


def downgrade() -> None:
    op.drop_index("ix_meeting_minutes_meeting_date", table_name="meeting_minutes")
    op.drop_table("meeting_minutes")
