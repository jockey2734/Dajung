"""add document graph tables (ADR-031)

문서 그래프 테이블 추가 (ADR-031).

Revision ID: 0006
Revises: 0005
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

_JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
_SOURCE = "source IN ('seed', 'code', 'model')"
_STATUS = "status IN ('approved', 'suggested')"


def upgrade() -> None:
    op.create_table(
        "kg_nodes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("key", sa.String(512), nullable=False),
        sa.Column("label", sa.String(512), nullable=False),
        sa.Column("attrs", _JSON, nullable=False),
        sa.Column("source", sa.String(10), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("kind", "key", name="uq_kg_nodes_kind_key"),
        sa.CheckConstraint(
            "kind IN ('document', 'name', 'role', 'event', 'series', 'item', 'supplier')",
            name="ck_kg_nodes_kind",
        ),
        sa.CheckConstraint(_SOURCE, name="ck_kg_nodes_source"),
        sa.CheckConstraint(_STATUS, name="ck_kg_nodes_status"),
    )
    op.create_table(
        "kg_edges",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("src_id", sa.Uuid(), sa.ForeignKey("kg_nodes.id"), nullable=False),
        sa.Column("dst_id", sa.Uuid(), sa.ForeignKey("kg_nodes.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("attrs", _JSON, nullable=False),
        sa.Column("source", sa.String(10), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "kind IN ('other_name', 'in_series', 'about', 'mentions')", name="ck_kg_edges_kind"
        ),
        sa.CheckConstraint(_SOURCE, name="ck_kg_edges_source"),
        sa.CheckConstraint(_STATUS, name="ck_kg_edges_status"),
    )
    op.create_index("ix_kg_edges_src_id", "kg_edges", ["src_id"])
    op.create_index("ix_kg_edges_dst_id", "kg_edges", ["dst_id"])


def downgrade() -> None:
    op.drop_index("ix_kg_edges_dst_id", table_name="kg_edges")
    op.drop_index("ix_kg_edges_src_id", table_name="kg_edges")
    op.drop_table("kg_edges")
    op.drop_table("kg_nodes")
