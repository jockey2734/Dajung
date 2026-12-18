"""찻장 change history tests (운하 2026-12-18).

찻장 변경 기록 테스트 (운하 2026-12-18).
"""

from __future__ import annotations

import uuid

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import PantryChange, User
from api.tests.conftest import ApiHarness


async def _headers(
    factory: async_sessionmaker[AsyncSession],
    *,
    role: str = "staff",
    can_edit_pantry: bool = False,
    name: str = "스태프",
) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=f"{uuid.uuid4().hex[:8]}@test.local",
            password_hash=hash_password("pw12345678"),
            name=name,
            role=role,
            status="active",
            profile={},
            can_edit_pantry=can_edit_pantry,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def _create(client: AsyncClient, headers: dict[str, str]) -> str:
    response = await client.post(
        "/pantry",
        json={"name": "운남 보이차", "kind": "tea", "remaining_pct": 75, "quantity": 2},
        headers=headers,
    )
    assert response.status_code == 201
    return str(response.json()["item"]["id"])


async def test_create_and_update_are_recorded_newest_first(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)
    item_id = await _create(client, headers)

    response = await client.patch(
        f"/pantry/{item_id}", json={"remaining_pct": 25, "quantity": 1}, headers=headers
    )
    assert response.status_code == 200

    response = await client.get(f"/pantry/{item_id}/changes", headers=headers)
    assert response.status_code == 200
    changes = response.json()["changes"]
    assert [c["action"] for c in changes] == ["update", "create"]
    assert changes[0]["changes"] == {"remaining_pct": [75, 25], "quantity": [2, 1]}
    assert changes[0]["changed_by"]["name"] == "스태프"
    assert changes[1]["changes"]["name"] == [None, "운남 보이차"]
    assert changes[1]["changes"]["remaining_pct"] == [None, 75]


async def test_save_without_changes_leaves_no_row(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)
    item_id = await _create(client, headers)

    response = await client.patch(f"/pantry/{item_id}", json={"remaining_pct": 75}, headers=headers)
    assert response.status_code == 200

    response = await client.get(f"/pantry/{item_id}/changes", headers=headers)
    assert [c["action"] for c in response.json()["changes"]] == ["create"]


async def test_delete_keeps_the_history_with_the_name(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)
    item_id = await _create(client, headers)

    response = await client.delete(f"/pantry/{item_id}", headers=headers)
    assert response.status_code == 204

    async with factory() as session:
        rows = (
            (
                await session.execute(
                    select(PantryChange).where(PantryChange.item_id == uuid.UUID(item_id))
                )
            )
            .scalars()
            .all()
        )
    actions = sorted(row.action for row in rows)
    assert actions == ["create", "delete"]
    deleted = next(row for row in rows if row.action == "delete")
    assert deleted.item_name == "운남 보이차"
    assert deleted.changes["quantity"] == [2, None]

    # Not shown yet: the item is gone, so its history route answers 404.
    # 아직 보이지 않는다: 품목이 없으니 기록 경로는 404.
    response = await client.get(f"/pantry/{item_id}/changes", headers=headers)
    assert response.status_code == 404


async def test_only_editors_read_the_history(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory)
    item_id = await _create(client, staff)

    viewer = await _headers(factory, role="member", name="부원")
    response = await client.get(f"/pantry/{item_id}/changes", headers=viewer)
    assert response.status_code == 403

    editor = await _headers(factory, role="member", can_edit_pantry=True, name="편집 부원")
    response = await client.get(f"/pantry/{item_id}/changes", headers=editor)
    assert response.status_code == 200


async def test_history_is_limited_to_fifty_rows(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)
    item_id = await _create(client, headers)
    for index in range(55):
        response = await client.patch(
            f"/pantry/{item_id}", json={"note": f"메모 {index}"}, headers=headers
        )
        assert response.status_code == 200

    response = await client.get(f"/pantry/{item_id}/changes", headers=headers)
    assert len(response.json()["changes"]) == 50
