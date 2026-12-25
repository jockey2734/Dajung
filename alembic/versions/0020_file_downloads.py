"""shared files and the download log

집행부 공유 파일과 내려받기 기록 (ADR-042).

Revision ID: 0020
Revises: 0019
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # New tables only: old code never reads or writes them, so migrate first, then pull.
    # 새 테이블만 만든다: 옛 코드는 읽지도 쓰지도 않으니 마이그레이션 먼저, 그다음 pull.
    op.create_table(
        "shared_files",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("note", sa.String(200), nullable=True),
        sa.Column(
            "added_by",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_shared_files_added_by"),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("path", name="uq_shared_files_path"),
    )
    op.create_table(
        "file_downloads",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", name="fk_file_downloads_user_id"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("ref", sa.String(128), nullable=False),
        sa.Column("file_name", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("kind IN ('document', 'shared')", name="ck_file_downloads_kind"),
    )
    op.create_index("ix_file_downloads_created_at", "file_downloads", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_file_downloads_created_at", table_name="file_downloads")
    op.drop_table("file_downloads")
    op.drop_table("shared_files")
