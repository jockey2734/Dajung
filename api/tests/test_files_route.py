"""Files listing route — qdrant scroll mocked.

파일 목록 라우트 — qdrant scroll 모킹.
"""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.app.routes import files as files_mod
from api.tests.conftest import ApiHarness


async def _headers(factory: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email="staff@test.local",
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role="staff",
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def test_files_aggregated_per_doc(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness

    def fake_scan() -> list[dict[str, object]]:
        return [
            {
                "doc_id": "d1",
                "source_file": "예산안.xlsx",
                "doc_type": "budget",
                "semester": "2025-1",
                "restricted": False,
                "chunk_count": 3,
            },
            {
                "doc_id": "d2",
                "source_file": "녹차.md",
                "doc_type": "tea_knowledge",
                "semester": None,
                "restricted": False,
                "chunk_count": 2,
                "curated": True,
            },
        ]

    monkeypatch.setattr(files_mod, "_scan_files", fake_scan)
    resp = await client.get("/files", headers=await _headers(factory))
    assert resp.status_code == 200
    files = resp.json()["files"]
    assert files[0]["source_file"] == "예산안.xlsx"
    assert files[0]["chunk_count"] == 3
    # Curated notes are flagged for the 정리 badge and edit link (ADR-036).
    # 정리 노트는 정리 배지·편집 링크용으로 표시된다 (ADR-036).
    assert [f["curated"] for f in files] == [False, True]


async def test_files_qdrant_down_503(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness

    def boom() -> list[dict[str, object]]:
        raise ConnectionError("qdrant down")

    monkeypatch.setattr(files_mod, "_scan_files", boom)
    resp = await client.get("/files", headers=await _headers(factory))
    assert resp.status_code == 503
    assert resp.json()["error"]["code"] == "qdrant_down"


async def test_files_requires_auth(api_harness: ApiHarness) -> None:
    client, *_ = api_harness
    assert (await client.get("/files")).status_code == 401


# --- preview panel (2026-12-13) ---
# --- 미리 보기 창 (2026-12-13) ---


async def test_preview_returns_description_and_chunks(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    seen: list[tuple[str, dict[str, str]]] = []

    def fake_load(doc_id: str, user: dict[str, str]) -> dict[str, object]:
        seen.append((doc_id, user))
        return {
            "doc_id": doc_id,
            "source_file": "예산안.xlsx",
            "doc_type": "budget",
            "semester": "2025-1",
            "restricted": False,
            "curated": False,
            "locked": False,
            "description": "2025-1 예산안 요약",
            "chunks": [{"index": 0, "locator": "Sheet1", "text": "가상 항목 1"}],
        }

    monkeypatch.setattr(files_mod, "load_preview", fake_load)
    resp = await client.get("/files/d1", headers=await _headers(factory))
    assert resp.status_code == 200
    body = resp.json()
    assert body["description"] == "2025-1 예산안 요약"
    assert body["chunks"][0]["text"] == "가상 항목 1"
    # The caller's role reaches the permission rule.
    # 호출한 사람의 역할이 권한 규칙까지 간다.
    assert seen[0][0] == "d1" and seen[0][1]["role"] == "staff"


async def test_preview_unknown_file_404(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(files_mod, "load_preview", lambda doc_id, user: None)
    resp = await client.get("/files/nope", headers=await _headers(factory))
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "file_not_found"


async def test_preview_qdrant_down_503(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness

    def boom(doc_id: str, user: dict[str, str]) -> None:
        raise ConnectionError("qdrant down")

    monkeypatch.setattr(files_mod, "load_preview", boom)
    resp = await client.get("/files/d1", headers=await _headers(factory))
    assert resp.status_code == 503


async def test_preview_requires_auth(api_harness: ApiHarness) -> None:
    client, *_ = api_harness
    assert (await client.get("/files/d1")).status_code == 401


async def test_preview_refuses_members(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    async with factory() as session:
        user = User(
            email="member@test.local",
            password_hash=hash_password("pw12345678"),
            name="부원",
            role="member",
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    headers = {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}
    assert (await client.get("/files/d1", headers=headers)).status_code == 403
