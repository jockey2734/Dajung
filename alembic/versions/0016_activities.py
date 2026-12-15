"""club activity log: activities and the teas served (ADR-039)

동아리 활동 기록: 활동과 나온 차 (ADR-039).

Revision ID: 0016
Revises: 0015
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None

# Frozen copies of the word lists at this revision; later list changes need their own migration.
# 이 리비전 시점의 단어 목록 사본. 나중에 목록을 바꾸면 새 마이그레이션이 필요하다.
KINDS = (
    "카페탐방", "커피 세미나", "티 세미나", "티클래스", "티파티", "다회",
    "MT", "총회", "홍보부스", "홈커밍데이", "동방투어", "기타",
)  # fmt: skip
FAMILIES = ("녹차", "백차", "황차", "우롱", "홍차", "보이차", "허브", "커피", "기타")


def _in(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{v}'" for v in values)


def upgrade() -> None:
    op.create_table(
        "activities",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("place", sa.Text(), nullable=True),
        sa.Column("attendees", sa.Integer(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "tastes",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "updated_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_activities_updated_by"),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(f"kind IN ({_in(KINDS)})", name="ck_activities_kind"),
        sa.CheckConstraint(
            "end_date IS NULL OR end_date >= start_date", name="ck_activities_dates"
        ),
        sa.CheckConstraint(
            "attendees IS NULL OR (attendees >= 0 AND attendees <= 300)",
            name="ck_activities_attendees",
        ),
    )
    op.create_index("ix_activities_start_date", "activities", ["start_date"])
    op.create_table(
        "activity_teas",
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE", name="fk_activity_teas_activity"),
            primary_key=True,
        ),
        sa.Column("position", sa.SmallInteger(), primary_key=True),
        sa.Column(
            "pantry_item_id",
            sa.Uuid(),
            sa.ForeignKey("pantry_items.id", ondelete="SET NULL", name="fk_activity_teas_pantry"),
            nullable=True,
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("family", sa.String(10), nullable=False),
        sa.CheckConstraint(f"family IN ({_in(FAMILIES)})", name="ck_activity_teas_family"),
    )


def downgrade() -> None:
    op.drop_table("activity_teas")
    op.drop_index("ix_activities_start_date", table_name="activities")
    op.drop_table("activities")
