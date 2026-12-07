"""Owner system tab: backup status API.

owner 시스템 탭: 백업 상태 API.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token
from api.app.db.models import BackupRun, User

ApiHarness = tuple[AsyncClient, async_sessionmaker[AsyncSession], object]
URL = "/admin/system/backups"


async def _seed_user(factory: async_sessionmaker[AsyncSession], role: str) -> dict[str, str]:
    user = User(
        email=f"{role}@example.com",
        password_hash="not-used",  # pragma: allowlist secret
        name=role,
        role=role,
        status="active",
        expires_at=None if role == "owner" else datetime.now(UTC) + timedelta(days=180),
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    token = create_access_token(user.id, user.email, user.role)
    return {"Authorization": f"Bearer {token}"}


async def _seed_run(
    factory: async_sessionmaker[AsyncSession],
    kind: str,
    *,
    ok: bool = True,
    hours_ago: float,
    name: str = "2026-12-07_0200",
    note: str | None = None,
) -> None:
    async with factory() as session:
        session.add(
            BackupRun(
                kind=kind,
                ok=ok,
                backup_name=name,
                note=note,
                finished_at=datetime.now(UTC) - timedelta(hours=hours_ago),
            )
        )
        await session.commit()


async def test_no_runs_is_stale(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _seed_user(factory, "owner")

    res = await client.get(URL, headers=headers)

    assert res.status_code == 200
    body = res.json()
    assert body["last_backup"] is None
    assert body["last_check"] is None
    assert body["last_failure"] is None
    assert body["backup_stale"] is True
    assert body["check_stale"] is True
    assert body["backup_stale_hours"] == 48
    assert body["check_stale_days"] == 8


async def test_recent_backup_and_passed_check_are_fresh(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _seed_user(factory, "owner")
    await _seed_run(factory, "backup", hours_ago=30, name="2026-12-06_0200")
    await _seed_run(factory, "backup", hours_ago=6, name="2026-12-07_0200")
    await _seed_run(factory, "restore_check", hours_ago=24 * 3, name="2026-12-04_0200")

    body = (await client.get(URL, headers=headers)).json()

    assert body["last_backup"]["backup_name"] == "2026-12-07_0200"
    assert body["last_check"]["backup_name"] == "2026-12-04_0200"
    assert body["last_check"]["ok"] is True
    assert body["backup_stale"] is False
    assert body["check_stale"] is False


async def test_old_backup_is_stale(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _seed_user(factory, "owner")
    await _seed_run(factory, "backup", hours_ago=49)

    body = (await client.get(URL, headers=headers)).json()

    assert body["backup_stale"] is True


async def test_failure_shown_only_when_newer_than_last_success(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _seed_user(factory, "owner")
    await _seed_run(factory, "backup", ok=False, hours_ago=30, note="old failure")
    await _seed_run(factory, "backup", hours_ago=20)

    body = (await client.get(URL, headers=headers)).json()
    assert body["last_failure"] is None

    await _seed_run(factory, "backup", ok=False, hours_ago=1, note="only 3GB free")
    body = (await client.get(URL, headers=headers)).json()

    assert body["last_failure"]["note"] == "only 3GB free"
    assert body["last_backup"]["ok"] is True
    # The last good backup is still recent, so it is not stale yet.
    # 마지막 정상 백업이 아직 최근이므로 stale은 아니다.
    assert body["backup_stale"] is False


async def test_failed_or_old_check_is_stale(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _seed_user(factory, "owner")
    await _seed_run(factory, "restore_check", ok=False, hours_ago=2, note="row mismatch")

    body = (await client.get(URL, headers=headers)).json()
    assert body["last_check"]["ok"] is False
    assert body["check_stale"] is True

    await _seed_run(factory, "restore_check", hours_ago=1)
    assert (await client.get(URL, headers=headers)).json()["check_stale"] is False


async def test_check_older_than_limit_is_stale(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _seed_user(factory, "owner")
    await _seed_run(factory, "restore_check", hours_ago=24 * 9)

    body = (await client.get(URL, headers=headers)).json()

    assert body["check_stale"] is True


async def test_only_owner_can_read(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    for role in ("president", "staff"):
        headers = await _seed_user(factory, role)
        res = await client.get(URL, headers=headers)
        assert res.status_code == 403, role
    assert (await client.get(URL)).status_code == 401
