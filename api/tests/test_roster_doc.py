"""Generated staff roster note: render, indexing hook, visibility (ADR-041).

운영진 명단 노트: 렌더·색인 연결·권한 (ADR-041). 가짜 이름만 쓴다.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from api.app import roster_doc
from api.app.core.config import settings
from api.app.core.pii import is_roster, mask_numbers
from api.app.core.security import create_access_token, hash_password
from api.app.db.base import Base
from api.app.db.models import StaffSemester, User
from api.app.ingest import pipeline
from api.app.ingest.chunker import Chunk
from api.app.ingest.metadata import build_payload, parse_frontmatter
from api.app.ingest.pipeline import IngestReport
from api.app.notes.paths import is_editable, list_notes
from api.app.rag.access import may_see
from api.app.rag.member_scope import MEMBER_DOC_TYPES, member_filter, member_may_see
from api.tests.conftest import ApiHarness


def _row(
    semester: str,
    department: str,
    name: str,
    position: str | None = None,
    user_id: uuid.UUID | None = None,
) -> StaffSemester:
    return StaffSemester(
        semester=semester,
        department=department,
        member_name=name,
        position=position,
        user_id=user_id,
    )


def test_render_orders_semesters_and_keeps_only_the_table() -> None:
    linked = uuid.uuid4()
    text = roster_doc.render_roster_doc(
        [
            _row("2026-2", "부서B", "이름1", "부장", user_id=linked),
            _row("2027-1", "부서A", "이름2", "차장"),
            _row("2027-1", "부서A", "이름3"),
        ]
    )

    newer = "## 2027년 1학기 (2027-1) 운영진·집행부·임원 명단"
    older = "## 2026년 2학기 (2026-2) 운영진·집행부·임원 명단"
    assert text.index(newer) < text.index(older)
    assert "| 부서 | 직책 | 이름 |" in text
    assert "| 부서A | 차장 | 이름2 |" in text
    assert "| 부서A | — | 이름3 |" in text
    assert "| 부서B | 부장 | 이름1 |" in text
    # Every semester section repeats the authority line (one per chunk).
    assert text.count(roster_doc.SECTION_AUTHORITY) == 2
    assert "빠진 사람이 있을 수 있다" not in text
    assert "관리자" not in text
    assert str(linked) not in text
    assert "user_id" not in text
    assert "@" not in text
    assert "지금 학기" not in text
    assert "다음 학기" not in text

    meta, _ = parse_frontmatter(text)
    assert meta["doc_type"] == "staff_roster"
    assert meta["curated"] is True
    assert meta["sensitivity"] == "low"
    assert "restricted" not in meta


def test_write_deletes_the_file_when_there_are_no_rows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    path = roster_doc.write_roster_doc([_row("2027-1", "부서A", "이름1")])
    assert path is not None and path.exists()
    assert not is_editable(path)
    assert list_notes() == []

    assert roster_doc.write_roster_doc([]) is None
    assert not path.exists()


def test_generated_payload_is_unrestricted_curated_and_not_locked_by_is_roster(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    path = roster_doc.write_roster_doc([_row("2027-1", "부서A", "이름1", "부장")])
    assert path is not None
    text = path.read_text(encoding="utf-8")
    meta, body = parse_frontmatter(text)
    _, counts = mask_numbers(body)
    assert not is_roster(counts, settings.pii_roster_threshold)

    payload = build_payload(
        path,
        None,
        Chunk(text=body, chunk_index=0, total_chunks=1, locator="sec:1"),
        "hash",
        frontmatter=meta,
    )
    assert payload["doc_type"] == "staff_roster"
    assert payload["restricted"] is False
    assert payload["curated"] is True
    assert payload["sensitivity"] == "low"
    assert payload["allowed_roles"] == []
    assert payload["semester"] == "2027-1"
    assert len(payload["last_modified"]) == 10


def test_roster_doc_is_hidden_from_members_but_visible_to_staff() -> None:
    payload = {
        "curated": True,
        "restricted": False,
        "doc_type": "staff_roster",
        "sensitivity": "low",
        "allowed_roles": [],
        "allowed_users": [],
    }
    assert "staff_roster" not in MEMBER_DOC_TYPES
    assert not member_may_see(payload)
    assert "staff_roster" not in str(member_filter())
    assert may_see(payload, {"id": "staff-1", "role": "staff"})
    assert may_see(payload, {"id": "president-1", "role": "president"})


async def _factory() -> tuple[async_sessionmaker[AsyncSession], AsyncEngine]:
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    return async_sessionmaker(engine, expire_on_commit=False), engine


async def test_refresh_writes_file_and_calls_ingest_with_newest_rows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    factory, engine = await _factory()
    seen: list[Path] = []

    def fake_ingest(path: Path, dry_run: bool = False) -> IngestReport:
        seen.append(path)
        return IngestReport()

    monkeypatch.setattr(pipeline, "run_ingest_file", fake_ingest)
    async with factory() as session:
        session.add_all([_row("2026-2", "부서A", "이름1"), _row("2027-1", "부서B", "이름2")])
        await session.commit()

    first = await roster_doc.refresh_roster_doc(factory)
    assert first.ok and first.path is not None and first.path.exists()
    assert "이름2" in first.path.read_text(encoding="utf-8")
    assert seen == [roster_doc.roster_doc_path()]

    async with factory() as session:
        await session.execute(delete(StaffSemester))
        await session.commit()
    deleted: list[Path] = []
    monkeypatch.setattr(roster_doc, "_delete_indexed_roster", lambda path: deleted.append(path))
    second = await roster_doc.refresh_roster_doc(factory)
    assert second.ok and second.path is None
    assert not roster_doc.roster_doc_path().exists()
    assert deleted == [roster_doc.roster_doc_path()]
    await engine.dispose()


async def _seed_owner(factory: async_sessionmaker[AsyncSession]) -> User:
    user = User(
        email="owner@example.com",
        password_hash=hash_password("pw12345678"),  # pragma: allowlist secret
        name="운영자",
        role="owner",
        status="active",
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return user


async def test_roster_routes_refresh_document_after_create_update_delete(
    api_harness: ApiHarness, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    seen: list[Path | None] = []

    def fake_ingest(path: Path, dry_run: bool = False) -> IngestReport:
        seen.append(path)
        return IngestReport()

    monkeypatch.setattr(pipeline, "run_ingest_file", fake_ingest)
    monkeypatch.setattr(roster_doc, "_delete_indexed_roster", lambda path: None)
    owner = await _seed_owner(factory)
    headers = {"Authorization": f"Bearer {create_access_token(owner.id, owner.email, owner.role)}"}

    created = await client.post(
        "/admin/roster",
        headers=headers,
        json={
            "semester": "2027-1",
            "department": "부서A",
            "member_name": "이름1",
            "position": "부장",
        },
    )
    assert created.status_code == 201
    path = roster_doc.roster_doc_path()
    assert path.exists() and "이름1" in path.read_text(encoding="utf-8")
    assert seen == [path]

    roster_id = created.json()["id"]
    updated = await client.patch(
        f"/admin/roster/{roster_id}", headers=headers, json={"position": "차장"}
    )
    assert updated.status_code == 200
    assert "차장" in path.read_text(encoding="utf-8")
    assert len(seen) == 2

    removed = await client.delete(f"/admin/roster/{roster_id}", headers=headers)
    assert removed.status_code == 204
    assert not path.exists()
    assert len(seen) == 2


async def test_roster_routes_do_not_fail_when_ingest_fails(
    api_harness: ApiHarness, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")

    def boom(path: Path, dry_run: bool = False) -> IngestReport:
        raise RuntimeError("local model down")

    monkeypatch.setattr(pipeline, "run_ingest_file", boom)
    owner = await _seed_owner(factory)
    headers = {"Authorization": f"Bearer {create_access_token(owner.id, owner.email, owner.role)}"}
    response = await client.post(
        "/admin/roster",
        headers=headers,
        json={"semester": "2027-1", "department": "부서A", "member_name": "이름1"},
    )
    assert response.status_code == 201
    assert roster_doc.roster_doc_path().exists()


def test_render_orders_by_department_and_position() -> None:
    text = roster_doc.render_roster_doc(
        [
            _row("2026-2", "총무부", "이름8", "부장"),
            _row("2026-2", "회장단", "이름2", "부회장"),
            _row("2026-2", "기획부", "이름5", "차장"),
            _row("2026-2", "운영지원부", "이름6", "부장"),
            _row("2026-2", "홍보부", "이름7", "부장"),
            _row("2026-2", "회장단", "이름1", "회장"),
            _row("2026-2", "기획부", "이름4", "부장"),
            _row("2026-2", "기타부", "이름9", "부장"),
        ]
    )
    order = ["이름1", "이름2", "이름4", "이름5", "이름6", "이름7", "이름8", "이름9"]
    positions = [text.index(name) for name in order]
    assert positions == sorted(positions)


def test_roster_note_is_labelled_current_info(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from api.app.rag.answer import source_kind

    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    path = roster_doc.write_roster_doc([_row("2026-2", "부서A", "이름1")])
    assert path is not None
    meta, _ = parse_frontmatter(path.read_text(encoding="utf-8"))
    payload = {"curated": True, "doc_type": meta["doc_type"], "source_file": path.name}
    assert source_kind(payload) == "현재 정보"
    assert source_kind({"curated": True, "source_file": "녹차.md"}) == "정리 자료"
