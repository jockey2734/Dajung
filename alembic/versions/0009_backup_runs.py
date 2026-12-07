"""add backup run log

백업 실행 기록 추가.

Revision ID: 0009
Revises: 0008
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Written by scripts/backup.sh and scripts/restore.sh through psql, so ids come from the DB.
    # scripts/backup.sh·restore.sh가 psql로 쓰므로 id는 DB가 만든다.
    op.create_table(
        "backup_runs",
        sa.Column("id", sa.Uuid(), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("backup_name", sa.String(40), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "finished_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("kind IN ('backup', 'restore_check')", name="ck_backup_runs_kind"),
    )


def downgrade() -> None:
    op.drop_table("backup_runs")
