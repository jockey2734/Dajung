"""give invitation codes a role and remember each account's code

통과번호에 역할을 두고 계정마다 가입 코드를 기록.

Revision ID: 0011
Revises: 0010
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Codes issued before this revision were all for 집행부.
    # 이 리비전 이전에 발급한 코드는 모두 집행부용이었다.
    op.add_column(
        "invitation_codes",
        sa.Column("role", sa.String(10), nullable=False, server_default="staff"),
    )
    op.create_check_constraint(
        "ck_invitation_codes_role", "invitation_codes", "role IN ('staff', 'member')"
    )
    op.add_column("users", sa.Column("invitation_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_users_invitation_id", "users", "invitation_codes", ["invitation_id"], ["id"]
    )


def downgrade() -> None:
    op.drop_constraint("fk_users_invitation_id", "users", type_="foreignkey")
    op.drop_column("users", "invitation_id")
    op.drop_constraint("ck_invitation_codes_role", "invitation_codes", type_="check")
    op.drop_column("invitation_codes", "role")
