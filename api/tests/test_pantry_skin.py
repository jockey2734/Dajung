"""Container skins on 찻장 items (2026-12-15).

찻장 품목의 용기 스킨 테스트 (2026-12-15).
"""

from __future__ import annotations

import uuid

from api.app.db.models import PantryItem
from api.tests.conftest import ApiHarness
from api.tests.test_pantry import _create_coffee, _headers_and_user


async def test_new_items_start_with_the_default_look(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    await _create_coffee(client, headers)
    item = (await client.get("/pantry", headers=headers)).json()["items"][0]
    assert item["skin"] is None


async def test_skin_is_set_kept_and_cleared(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    created = await client.post(
        "/pantry",
        json={"name": "보이 숙차", "kind": "tea", "remaining_pct": 100, "skin": "puerh_cake"},
        headers=headers,
    )
    assert created.status_code == 201
    item_id = created.json()["item"]["id"]
    assert created.json()["item"]["skin"] == "puerh_cake"

    # Other edits leave the skin alone.
    # 다른 칸을 고쳐도 스킨은 그대로다.
    kept = await client.patch(f"/pantry/{item_id}", json={"remaining_pct": 50}, headers=headers)
    assert kept.json()["item"]["skin"] == "puerh_cake"

    changed = await client.patch(
        f"/pantry/{item_id}", json={"skin": "longjing_jade"}, headers=headers
    )
    assert changed.json()["item"]["skin"] == "longjing_jade"

    # null = back to the kind's default look.
    # null = 종류별 기본 모양으로.
    cleared = await client.patch(f"/pantry/{item_id}", json={"skin": None}, headers=headers)
    assert cleared.json()["item"]["skin"] is None


async def test_unknown_skin_is_refused(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers)
    response = await client.patch(f"/pantry/{item_id}", json={"skin": "gold_tin"}, headers=headers)
    assert response.status_code == 422


async def test_retired_skin_reads_back_as_default(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers)
    async with factory() as session:
        item = await session.get(PantryItem, uuid.UUID(item_id))
        assert item is not None
        item.skin = "retired_skin"
        await session.commit()
    listed = (await client.get("/pantry", headers=headers)).json()["items"][0]
    assert listed["skin"] is None
