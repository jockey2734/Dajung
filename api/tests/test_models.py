"""Schema sanity checks on ORM metadata — no database needed.

ORM 메타데이터 스키마 검증 — 데이터베이스 불필요.
"""

from __future__ import annotations

from sqlalchemy import CheckConstraint, Index, UniqueConstraint

import api.app.db.models  # noqa: F401 — register tables on Base.metadata
from api.app.db.base import Base


def test_tables_registered() -> None:
    assert {
        "users",
        "invitation_codes",
        "president_transfers",
        "staff_semesters",
    } <= set(Base.metadata.tables)


def test_users_columns_match_webapp_plan() -> None:
    users = Base.metadata.tables["users"]
    expected = {
        "id",
        "email",
        "password_hash",
        "name",
        "nickname",
        "memory_enabled",
        "can_edit_pantry",
        "role",
        "title",
        "status",
        "profile",
        "expires_at",
        # Signup code, ADR-034.
        # 가입 통과번호, ADR-034.
        "invitation_id",
        # Admin quota controls, 2026-12-08.
        # 관리자 한도 조절, 2026-12-08.
        "quota_unlimited",
        "daily_limit_override",
        "quota_reset_at",
        "must_change_password",
        "last_seen_at",
        "created_at",
        "updated_at",
    }
    assert set(users.columns.keys()) == expected


def test_users_email_unique() -> None:
    users = Base.metadata.tables["users"]
    assert any(index.unique for index in users.indexes if "email" in index.columns)


def test_users_check_constraints() -> None:
    users = Base.metadata.tables["users"]
    checks = [c for c in users.constraints if isinstance(c, CheckConstraint)]
    names = {c.name for c in checks}
    assert {"ck_users_role", "ck_users_status"} <= names
    role_check = next(c for c in checks if c.name == "ck_users_role")
    assert "president" in str(role_check.sqltext)


def test_users_have_single_president_partial_index() -> None:
    users = Base.metadata.tables["users"]
    index = next(
        index
        for index in users.indexes
        if isinstance(index, Index) and index.name == "uq_users_single_president"
    )
    assert index.unique is True
    assert index.dialect_options["postgresql"]["where"] is not None
    assert index.dialect_options["sqlite"]["where"] is not None


def test_invitation_code_links_to_users() -> None:
    codes = Base.metadata.tables["invitation_codes"]
    referenced = {fk.column.table.name for fk in codes.foreign_keys}
    assert referenced == {"users"}


def test_admin_core_tables_link_to_users() -> None:
    transfers = Base.metadata.tables["president_transfers"]
    semesters = Base.metadata.tables["staff_semesters"]
    assert {fk.column.table.name for fk in transfers.foreign_keys} == {"users"}
    assert {fk.column.table.name for fk in semesters.foreign_keys} == {"users"}
    assert any(
        isinstance(constraint, UniqueConstraint)
        and constraint.name == "uq_staff_semesters_semester_member"
        for constraint in semesters.constraints
    )


def test_kg_tables_have_unique_node_key_and_value_checks() -> None:
    nodes = Base.metadata.tables["kg_nodes"]
    edges = Base.metadata.tables["kg_edges"]
    unique = {
        tuple(c.name for c in constraint.columns)
        for constraint in nodes.constraints
        if isinstance(constraint, UniqueConstraint)
    }
    assert ("kind", "key") in unique
    checks = {c.name for t in (nodes, edges) for c in t.constraints if c.name}
    assert {
        "ck_kg_nodes_kind",
        "ck_kg_nodes_source",
        "ck_kg_nodes_status",
        "ck_kg_edges_kind",
        "ck_kg_edges_source",
        "ck_kg_edges_status",
    } <= checks


def test_kg_edges_point_at_nodes_and_are_indexed() -> None:
    edges = Base.metadata.tables["kg_edges"]
    targets = {fk.column.table.name for fk in edges.foreign_keys}
    assert targets == {"kg_nodes"}
    indexed = {tuple(c.name for c in index.columns) for index in edges.indexes}
    assert {("src_id",), ("dst_id",)} <= indexed


def test_backup_runs_table_checks_kind() -> None:
    runs = Base.metadata.tables["backup_runs"]
    assert {c.name for c in runs.columns} == {
        "id",
        "kind",
        "ok",
        "backup_name",
        "note",
        "finished_at",
    }
    assert "ck_backup_runs_kind" in {c.name for c in runs.constraints if c.name}
