"""Curated notes routes over HTTP with synthetic accounts; ingest faked (ADR-036).

합성 계정으로 보는 정리 노트 HTTP 라우트. ingest는 가짜 (ADR-036).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.app.ingest.pipeline import IngestReport
from api.app.notes import indexing
from api.app.notes.paths import note_id
from api.tests.conftest import ApiHarness


@pytest.fixture(autouse=True)
def _fake_ingest(monkeypatch: pytest.MonkeyPatch) -> list[Path]:
    seen: list[Path] = []

    def fake(path: Path) -> IngestReport:
        seen.append(path)
        return IngestReport()

    monkeypatch.setattr(indexing, "run_ingest_file", fake)
    return seen


async def _seed(factory: async_sessionmaker[AsyncSession], role: str) -> dict[str, str]:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:6]}@example.com",
        password_hash=hash_password("pw12345678"),  # pragma: allowlist secret
        name=f"{role} 계정",
        role=role,
        status="active",
        expires_at=None if role == "owner" else datetime.now(UTC) + timedelta(days=30),
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


def _ids(root: Path) -> tuple[str, str]:
    return note_id(root / "tea" / "녹차.md"), note_id(root / "rules" / "비밀.md")


async def _save(
    client: AsyncClient, headers: dict[str, str], doc_id: str, body: str
) -> dict[str, Any]:
    note = (await client.get(f"/notes/{doc_id}", headers=headers)).json()
    res = await client.put(
        f"/notes/{doc_id}", headers=headers, json={"base_hash": note["content_hash"], "body": body}
    )
    assert res.status_code == 200, res.text
    saved: dict[str, Any] = res.json()
    return saved


async def test_normal_members_get_nothing(api_harness: ApiHarness, notes_root: Path) -> None:
    client, factory, _ = api_harness
    member = await _seed(factory, "member")
    tea, _ = _ids(notes_root)
    assert (await client.get("/notes/folders", headers=member)).status_code == 403
    assert (await client.get(f"/notes/{tea}", headers=member)).status_code == 403


async def test_staff_read_save_and_reindex(
    api_harness: ApiHarness, notes_root: Path, _fake_ingest: list[Path]
) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    tea, _ = _ids(notes_root)
    got = (await client.get(f"/notes/{tea}", headers=staff)).json()
    assert got["folder"] == "tea" and got["name"] == "녹차" and got["body"].startswith("# 녹차")
    assert got["can_restore"] is False and got["can_hide"] is False
    saved = await _save(client, staff, tea, "# 녹차\n75도.")
    assert saved["saved_by_name"] == "staff 계정"
    assert _fake_ingest == [notes_root / "tea" / "녹차.md"]
    again = (await client.get(f"/notes/{tea}", headers=staff)).json()
    assert again["index_status"] == "done"


async def test_stale_hash_is_409(api_harness: ApiHarness, notes_root: Path) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    tea, _ = _ids(notes_root)
    res = await client.put(f"/notes/{tea}", headers=staff, json={"base_hash": "old", "body": "x"})
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "note_conflict"


async def test_restricted_notes_are_for_owner_and_president(
    api_harness: ApiHarness, notes_root: Path
) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    president = await _seed(factory, "president")
    _, secret = _ids(notes_root)
    assert (await client.get(f"/notes/{secret}", headers=staff)).status_code == 403
    assert (await client.get(f"/notes/{secret}", headers=president)).status_code == 200


async def test_current_info_is_not_a_note(api_harness: ApiHarness, notes_root: Path) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    info = note_id(notes_root / "현재_정보.md")
    assert (await client.get(f"/notes/{info}", headers=owner)).status_code == 404


async def test_create_validates_and_refuses_duplicates(
    api_harness: ApiHarness, notes_root: Path
) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    assert (await client.get("/notes/folders", headers=staff)).json() == ["rules", "tea"]
    new = {"folder": "tea", "name": "백차 가이드", "body": "# 백차"}
    res = await client.post("/notes", headers=staff, json=new)
    assert res.status_code == 201 and res.json()["name"] == "백차_가이드"
    assert (await client.post("/notes", headers=staff, json=new)).status_code == 409
    bad = await client.post("/notes", headers=staff, json={**new, "name": "../x"})
    assert bad.status_code == 422


async def test_versions_restore_hide_and_owner_only_unhide(
    api_harness: ApiHarness, notes_root: Path
) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    president = await _seed(factory, "president")
    owner = await _seed(factory, "owner")
    tea, _ = _ids(notes_root)
    await _save(client, staff, tea, "첫 판")
    await _save(client, staff, tea, "둘째 판")
    versions = (await client.get(f"/notes/{tea}/versions", headers=staff)).json()
    assert [v["kind"] for v in versions] == ["save", "save", "server_edit"]
    first, current = versions[1]["version_id"], versions[0]["version_id"]
    one = (await client.get(f"/notes/{tea}/versions/{first}", headers=staff)).json()
    assert one["body"].strip() == "첫 판"

    # Staff can neither restore nor hide.
    # 집행부는 되돌리기도 숨기기도 못 한다.
    assert (
        await client.post(f"/notes/{tea}/versions/{first}/restore", headers=staff)
    ).status_code == 403
    assert (
        await client.post(f"/notes/{tea}/versions/{first}/hide", headers=staff)
    ).status_code == 403

    # The current version cannot be hidden.
    # 현재 판은 숨길 수 없다.
    assert (
        await client.post(f"/notes/{tea}/versions/{current}/hide", headers=president)
    ).status_code == 409

    hidden = await client.post(f"/notes/{tea}/versions/{first}/hide", headers=president)
    assert hidden.status_code == 200
    assert first not in [v["version_id"] for v in hidden.json()]
    assert (
        await client.get(f"/notes/{tea}/versions/{first}", headers=president)
    ).status_code == 404
    seen_by_owner = (await client.get(f"/notes/{tea}/versions", headers=owner)).json()
    assert {v["version_id"]: v["hidden"] for v in seen_by_owner}[first] is True
    assert (
        await client.post(f"/notes/{tea}/versions/{first}/unhide", headers=president)
    ).status_code == 403
    assert (
        await client.post(f"/notes/{tea}/versions/{first}/unhide", headers=owner)
    ).status_code == 200

    restored = await client.post(f"/notes/{tea}/versions/{first}/restore", headers=president)
    assert restored.status_code == 200
    assert restored.json()["body"].strip() == "첫 판"
