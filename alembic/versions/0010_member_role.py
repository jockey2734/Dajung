"""add the normal member role and the role change audit

일반 부원 역할과 역할 변경 감사 추가.

Revision ID: 0010
Revises: 0009
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint(
        "ck_users_role", "users", "role IN ('owner', 'president', 'staff', 'member')"
    )
    op.create_table(
        "role_changes",
        sa.Column("id", sa.Uuid(), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("from_role", sa.String(10), nullable=False),
        sa.Column("to_role", sa.String(10), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("reason", sa.String(20), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "reason IN ('term_expired', 'promoted', 'demoted')", name="ck_role_changes_reason"
        ),
    )


def downgrade() -> None:
    op.drop_table("role_changes")
    users = sa.table(
        "users",
        sa.column("role", sa.String()),
        sa.column("expires_at", sa.DateTime(timezone=True)),
    )
    # The old schema has no members: they go back to staff with an already-ended term.
    # 옛 스키마엔 일반 부원이 없다: 이미 끝난 임기의 staff로 돌린다.
    op.execute(
        users.update()
        .where(users.c.role == "member")
        .values(role="staff", expires_at=sa.func.now())
    )
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint("ck_users_role", "users", "role IN ('owner', 'president', 'staff')")
