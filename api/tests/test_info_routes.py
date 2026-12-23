"""Current-info routes over HTTP with synthetic accounts; ingest faked (ADR-035).

합성 계정으로 보는 현재 정보 HTTP 라우트. ingest는 가짜 (ADR-035).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.app.info import indexing
from api.app.info.service import info_path
from api.app.ingest.pipeline import IngestReport
from api.tests.conftest import ApiHarness


@pytest.fixture(autouse=True)
def _sandbox(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    monkeypatch.setattr(indexing, "run_ingest_file", lambda path, dry_run=False: IngestReport())


async def _seed(factory: async_sessionmaker[AsyncSession], role: str) -> User:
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
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


_FEE = {"title": "회비", "body": "학기당 30,000원."}


async def test_normal_members_get_nothing(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    member = await _seed(factory, "member")
    headers = _headers(member)
    assert (await client.get("/info", headers=headers)).status_code == 403
    put = await client.put(
        "/info", headers=headers, json={"base_version_id": None, "sections": [_FEE]}
    )
    assert put.status_code == 403
    assert (await client.get("/info/versions", headers=headers)).status_code == 403


async def test_before_any_save_the_page_starts_with_default_titles(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    body = (await client.get("/info", headers=_headers(staff))).json()
    assert body["version_id"] is None
    assert [s["title"] for s in body["sections"]] == ["회비", "쓰는 플랫폼", "집행부 결정"]
    assert (body["index_status"], body["can_restore"]) == (None, False)


async def test_staff_save_writes_the_file_and_indexes_it(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    response = await client.put(
        "/info", headers=_headers(staff), json={"base_version_id": None, "sections": [_FEE]}
    )
    assert response.status_code == 200
    assert response.json()["seq"] == 1
    assert "## 회비" in info_path().read_text(encoding="utf-8")
    # Background tasks finish before the test client returns.
    # 백그라운드 작업은 테스트 클라이언트가 돌아오기 전에 끝난다.
    now = (await client.get("/info", headers=_headers(staff))).json()
    assert (now["index_status"], now["saved_by_name"]) == ("done", "staff 계정")


async def test_a_stale_base_is_a_409_with_the_conflict_message(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    first = (
        await client.put(
            "/info", headers=_headers(staff), json={"base_version_id": None, "sections": [_FEE]}
        )
    ).json()
    await client.put(
        "/info",
        headers=_headers(staff),
        json={
            "base_version_id": first["version_id"],
            "sections": [_FEE, {"title": "b", "body": ""}],
        },
    )
    stale = await client.put(
        "/info",
        headers=_headers(staff),
        json={"base_version_id": first["version_id"], "sections": [_FEE]},
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "info_conflict"
    assert "먼저 저장" in stale.json()["error"]["message"]


async def test_a_broken_limit_is_a_422(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    response = await client.put(
        "/info",
        headers=_headers(staff),
        json={"base_version_id": None, "sections": [{"title": "가" * 41, "body": ""}]},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "info_invalid"


async def test_history_lists_and_shows_versions(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    first = (
        await client.put(
            "/info", headers=_headers(staff), json={"base_version_id": None, "sections": [_FEE]}
        )
    ).json()
    listed = (await client.get("/info/versions", headers=_headers(staff))).json()
    assert [(v["seq"], v["titles"], v["saved_by_name"]) for v in listed] == [
        (1, ["회비"], "staff 계정")
    ]
    one = await client.get(f"/info/versions/{first['version_id']}", headers=_headers(staff))
    assert one.json()["sections"][0]["body"] == "학기당 30,000원."
    missing = await client.get(f"/info/versions/{uuid.uuid4()}", headers=_headers(staff))
    assert missing.status_code == 404


async def test_only_owner_and_president_restore(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    president = await _seed(factory, "president")
    first = (
        await client.put(
            "/info", headers=_headers(staff), json={"base_version_id": None, "sections": [_FEE]}
        )
    ).json()
    await client.put(
        "/info",
        headers=_headers(staff),
        json={"base_version_id": first["version_id"], "sections": [{"title": "회비", "body": "x"}]},
    )
    path = f"/info/versions/{first['version_id']}/restore"
    assert (await client.post(path, headers=_headers(staff))).status_code == 403
    restored = await client.post(path, headers=_headers(president))
    assert restored.status_code == 200
    body = restored.json()
    assert (body["seq"], body["sections"][0]["body"], body["can_restore"]) == (
        3,
        "학기당 30,000원.",
        True,
    )


async def test_only_owner_and_president_delete_a_past_version(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _seed(factory, "staff")
    owner = await _seed(factory, "owner")
    president = await _seed(factory, "president")
    ids: list[str] = []
    for body in ("첫 판", "둘째 판", "셋째 판"):
        saved = await client.put(
            "/info",
            headers=_headers(staff),
            json={
                "base_version_id": ids[-1] if ids else None,
                "sections": [{"title": "회비", "body": body}],
            },
        )
        ids.append(saved.json()["version_id"])

    first = f"/info/versions/{ids[0]}"
    assert (await client.delete(first, headers=_headers(staff))).status_code == 403
    assert (await client.delete(first, headers=_headers(president))).status_code == 204
    assert (await client.delete(first, headers=_headers(president))).status_code == 404
    assert (await client.get(first, headers=_headers(staff))).status_code == 404

    current = await client.delete(f"/info/versions/{ids[2]}", headers=_headers(owner))
    assert current.status_code == 409
    assert current.json()["error"]["code"] == "info_current_version"
    assert (
        await client.delete(f"/info/versions/{ids[1]}", headers=_headers(owner))
    ).status_code == 204

    listed = (await client.get("/info/versions", headers=_headers(staff))).json()
    assert [v["seq"] for v in listed] == [3]
    assert "셋째 판" in info_path().read_text(encoding="utf-8")


async def test_a_version_restored_from_a_deleted_one_stays(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    president = await _seed(factory, "president")
    headers = _headers(president)
    first = (
        await client.put(
            "/info", headers=headers, json={"base_version_id": None, "sections": [_FEE]}
        )
    ).json()["version_id"]
    await client.post(f"/info/versions/{first}/restore", headers=headers)
    assert (await client.delete(f"/info/versions/{first}", headers=headers)).status_code == 204
    listed = (await client.get("/info/versions", headers=headers)).json()
    assert [(v["seq"], v["restored_from"]) for v in listed] == [(2, None)]
    now = (await client.get("/info", headers=headers)).json()
    assert now["sections"][0]["body"] == _FEE["body"]
