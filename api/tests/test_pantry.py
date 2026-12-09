"""Pantry CRUD routes tests.

찻장 CRUD 라우터 테스트.
"""

from __future__ import annotations

import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import PantryItem, User
from api.tests.conftest import ApiHarness


async def _headers_and_user(
    factory: async_sessionmaker[AsyncSession],
) -> tuple[dict[str, str], str]:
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
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}, str(
        user.id
    )


async def _create_coffee(
    client: AsyncClient,
    headers: dict[str, str],
    *,
    name: str = "Test Coffee",
    capacity_g: int = 1000,
    remaining_pct: int = 50,
    note: str = "Test note",
) -> str:
    response = await client.post(
        "/pantry",
        json={
            "name": name,
            "kind": "coffee",
            "remaining_pct": remaining_pct,
            "capacity_g": capacity_g,
            "note": note,
        },
        headers=headers,
    )
    assert response.status_code == 201
    return str(response.json()["item"]["id"])


async def test_pantry_crud_round_trip(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, user_id = await _headers_and_user(factory)

    # 1. GET (empty)
    resp = await client.get("/pantry", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["items"] == []
    assert data["coffee_alert"]["alert"] is True
    assert data["coffee_alert"]["total_estimated_g"] == 0

    # 2. POST (new coffee item)
    resp = await client.post(
        "/pantry",
        json={
            "name": "Ethiopia Yirgacheffe",
            "kind": "coffee",
            "remaining_pct": 50,
            "capacity_g": 500,
            "note": "Acidic",
        },
        headers=headers,
    )
    assert resp.status_code == 201
    created_item = resp.json()["item"]
    item_id = created_item["id"]
    assert created_item["name"] == "Ethiopia Yirgacheffe"
    assert created_item["estimated_g"] == 250
    assert created_item["updated_by"]["id"] == user_id

    # 3. GET (should contain 1 item)
    resp = await client.get("/pantry", headers=headers)
    data = resp.json()
    assert len(data["items"]) == 1
    assert data["coffee_alert"]["alert"] is True
    assert data["coffee_alert"]["total_estimated_g"] == 250

    # 4. PATCH (update remaining_pct to 100)
    resp = await client.patch(
        f"/pantry/{item_id}",
        json={"remaining_pct": 100},
        headers=headers,
    )
    assert resp.status_code == 200
    updated_item = resp.json()["item"]
    assert updated_item["remaining_pct"] == 100
    assert updated_item["estimated_g"] == 500
    assert resp.json()["coffee_alert"]["alert"] is False
    assert resp.json()["coffee_alert"]["total_estimated_g"] == 500

    # 5. GET (should reflect update)
    resp = await client.get("/pantry", headers=headers)
    data = resp.json()
    assert data["items"][0]["remaining_pct"] == 100
    assert data["coffee_alert"]["alert"] is False

    # 6. DELETE
    resp = await client.delete(f"/pantry/{item_id}", headers=headers)
    assert resp.status_code == 204

    # 7. GET (empty again)
    resp = await client.get("/pantry", headers=headers)
    data = resp.json()
    assert data["items"] == []
    assert data["coffee_alert"]["alert"] is True


async def test_pantry_banner_calculation(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)

    # 1. Add tea (should not affect coffee banner)
    await client.post(
        "/pantry",
        json={
            "name": "Jasmine Tea",
            "kind": "tea",
            "remaining_pct": 100,
        },
        headers=headers,
    )

    # 2. Add coffee with NULL capacity_g (should not affect banner)
    await client.post(
        "/pantry",
        json={
            "name": "Unknown Coffee",
            "kind": "coffee",
            "remaining_pct": 50,
            "capacity_g": None,
        },
        headers=headers,
    )

    resp = await client.get("/pantry", headers=headers)
    data = resp.json()
    assert data["coffee_alert"]["total_estimated_g"] == 0

    # 3. Add valid coffee
    await client.post(
        "/pantry",
        json={
            "name": "Espresso Blend",
            "kind": "coffee",
            "remaining_pct": 25,
            "capacity_g": 1000,
        },
        headers=headers,
    )

    resp = await client.get("/pantry", headers=headers)
    data = resp.json()
    # 1000g * 25% = 250g
    assert data["coffee_alert"]["total_estimated_g"] == 250
    assert data["coffee_alert"]["alert"] is True

    # 4. Add another valid coffee
    await client.post(
        "/pantry",
        json={
            "name": "Decaf Blend",
            "kind": "coffee",
            "remaining_pct": 75,
            "capacity_g": 500,
        },
        headers=headers,
    )

    resp = await client.get("/pantry", headers=headers)
    data = resp.json()
    # 250g + (500g * 75%) = 250 + 375 = 625g
    assert data["coffee_alert"]["total_estimated_g"] == 625
    assert data["coffee_alert"]["alert"] is False


async def test_tea_weight_gets_an_estimate_but_not_the_coffee_banner(
    api_harness: ApiHarness,
) -> None:
    # Every kind can carry a weight; only coffee counts toward the low-stock banner.
    # 모든 종류에 무게를 적을 수 있고, 부족 배너에는 커피만 들어간다.
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    response = await client.post(
        "/pantry",
        json={"name": "예시녹차", "kind": "tea", "remaining_pct": 50, "capacity_g": 200},
        headers=headers,
    )
    assert response.status_code == 201
    item = response.json()["item"]
    assert (item["capacity_g"], item["estimated_g"]) == (200, 100)
    assert response.json()["coffee_alert"]["total_estimated_g"] == 0

    patched = await client.patch(
        f"/pantry/{item['id']}", json={"remaining_pct": 25}, headers=headers
    )
    assert patched.json()["item"]["estimated_g"] == 50


async def test_pantry_rejects_invalid_sort_and_order(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)

    assert (await client.get("/pantry?sort=bad", headers=headers)).status_code == 422
    assert (await client.get("/pantry?order=bad", headers=headers)).status_code == 422


async def test_patch_explicit_null_clears_capacity(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers)

    response = await client.patch(f"/pantry/{item_id}", json={"capacity_g": None}, headers=headers)

    assert response.status_code == 200
    assert response.json()["item"]["capacity_g"] is None
    assert response.json()["item"]["estimated_g"] is None
    async with factory() as session:
        item = await session.get(PantryItem, uuid.UUID(item_id))
    assert item is not None
    assert item.capacity_g is None


async def test_patch_omitted_capacity_preserves_value(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers, capacity_g=800)

    response = await client.patch(
        f"/pantry/{item_id}", json={"note": "Updated note"}, headers=headers
    )

    assert response.status_code == 200
    assert response.json()["item"]["capacity_g"] == 800
    assert response.json()["item"]["estimated_g"] == 400
    async with factory() as session:
        item = await session.get(PantryItem, uuid.UUID(item_id))
    assert item is not None
    assert item.capacity_g == 800


async def test_patch_explicit_null_clears_note(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers, note="Remove me")

    response = await client.patch(f"/pantry/{item_id}", json={"note": None}, headers=headers)

    assert response.status_code == 200
    assert response.json()["item"]["note"] is None
    async with factory() as session:
        item = await session.get(PantryItem, uuid.UUID(item_id))
    assert item is not None
    assert item.note is None


async def test_patch_cleared_capacity_is_excluded_from_coffee_alert(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    cleared_id = await _create_coffee(
        client, headers, name="Cleared Coffee", capacity_g=1000, remaining_pct=50
    )
    await _create_coffee(client, headers, name="Counted Coffee", capacity_g=400, remaining_pct=50)

    response = await client.patch(
        f"/pantry/{cleared_id}", json={"capacity_g": None}, headers=headers
    )

    assert response.status_code == 200
    assert response.json()["coffee_alert"] == {
        "alert": True,
        "total_estimated_g": 200,
        "threshold_g": 500,
    }


async def test_pantry_requires_auth(api_harness: ApiHarness) -> None:
    client, *_ = api_harness
    assert (await client.get("/pantry")).status_code == 401
    assert (await client.post("/pantry", json={})).status_code == 401
    assert (await client.patch("/pantry/123", json={})).status_code == 401
    assert (await client.delete("/pantry/123")).status_code == 401


async def test_quantity_counts_full_packs_plus_the_open_one(api_harness: ApiHarness) -> None:
    # 운하, 2026-12-05: 수량 = packs; 잔량% applies only to the one that is open.
    # 200 g x 3 at 50% -> 200 x 2 + 200 x 50% = 500 g.
    # 운하 2026-12-05: 수량 = 봉지 수. 잔량%는 연 한 봉지에만 적용한다.
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    response = await client.post(
        "/pantry",
        json={
            "name": "예시원두",
            "kind": "coffee",
            "remaining_pct": 50,
            "capacity_g": 200,
            "quantity": 3,
        },
        headers=headers,
    )
    assert response.status_code == 201
    item = response.json()["item"]
    assert (item["quantity"], item["estimated_g"]) == (3, 500)
    assert response.json()["coffee_alert"] == {
        "alert": False,
        "total_estimated_g": 500,
        "threshold_g": 500,
    }

    patched = await client.patch(f"/pantry/{item['id']}", json={"quantity": 1}, headers=headers)
    assert (patched.json()["item"]["quantity"], patched.json()["item"]["estimated_g"]) == (1, 100)
    assert patched.json()["coffee_alert"]["alert"] is True


async def test_quantity_defaults_to_one_pack(api_harness: ApiHarness) -> None:
    # Items made before 수량 existed, and new ones that omit it, are one pack.
    # 수량 이전에 만든 항목과 수량을 빼고 만든 새 항목은 한 봉지다.
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers, capacity_g=1000, remaining_pct=50)
    items = (await client.get("/pantry", headers=headers)).json()["items"]
    assert [(i["id"], i["quantity"], i["estimated_g"]) for i in items] == [(item_id, 1, 500)]


async def test_counted_items_need_no_weight(api_harness: ApiHarness) -> None:
    # Tea bags: 20개, no weight, so no gram estimate.
    # 티백: 20개, 무게 없음, 그래서 그램 추정도 없음.
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    response = await client.post(
        "/pantry",
        json={"name": "예시티백", "kind": "tea", "remaining_pct": 100, "quantity": 20},
        headers=headers,
    )
    assert response.status_code == 201
    item = response.json()["item"]
    assert (item["quantity"], item["capacity_g"], item["estimated_g"]) == (20, None, None)


async def test_zero_quantity_means_nothing_left(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers, capacity_g=200, remaining_pct=100)
    patched = await client.patch(f"/pantry/{item_id}", json={"quantity": 0}, headers=headers)
    assert patched.status_code == 200
    assert patched.json()["item"]["estimated_g"] == 0
    assert patched.json()["coffee_alert"]["total_estimated_g"] == 0


async def test_quantity_out_of_range_is_rejected(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, headers)
    for bad in (-1, 1000):
        response = await client.patch(f"/pantry/{item_id}", json={"quantity": bad}, headers=headers)
        assert response.status_code == 422


async def _member_headers(
    factory: async_sessionmaker[AsyncSession], *, can_edit_pantry: bool
) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=f"member-{can_edit_pantry}@test.local",
            password_hash=hash_password("pw12345678"),
            name="부원",
            role="member",
            status="active",
            profile={},
            can_edit_pantry=can_edit_pantry,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def test_members_view_the_pantry_but_edit_only_when_granted(
    api_harness: ApiHarness,
) -> None:
    # ADR-034 amendment: every member reads; only a granted member writes.
    # ADR-034 개정: 모든 부원이 보고, 허락받은 부원만 쓴다.
    client, factory, _ = api_harness
    staff_headers, _ = await _headers_and_user(factory)
    item_id = await _create_coffee(client, staff_headers)
    viewer = await _member_headers(factory, can_edit_pantry=False)
    editor = await _member_headers(factory, can_edit_pantry=True)

    listed = await client.get("/pantry", headers=viewer)
    blocked_post = await client.post(
        "/pantry", json={"name": "차", "kind": "tea", "remaining_pct": 50}, headers=viewer
    )
    blocked_patch = await client.patch(
        f"/pantry/{item_id}", json={"remaining_pct": 25}, headers=viewer
    )
    blocked_delete = await client.delete(f"/pantry/{item_id}", headers=viewer)
    allowed_patch = await client.patch(
        f"/pantry/{item_id}", json={"remaining_pct": 25}, headers=editor
    )
    allowed_delete = await client.delete(f"/pantry/{item_id}", headers=editor)

    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["items"]] == [item_id]
    assert blocked_post.status_code == 403
    assert blocked_patch.status_code == 403
    assert blocked_delete.status_code == 403
    assert allowed_patch.status_code == 200
    assert allowed_delete.status_code == 204
