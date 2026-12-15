"""Activity log routes and rules (ADR-039).

활동 기록 라우터와 규칙 테스트 (ADR-039).
"""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.activities.vocab import MAX_TEAS, semester_of, semester_range
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import Activity, PantryItem, User
from api.tests.conftest import ApiHarness


async def _headers(factory: async_sessionmaker[AsyncSession], role: str) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=f"{role}-{uuid.uuid4().hex[:6]}@test.local",
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def _pantry_item(factory: async_sessionmaker[AsyncSession]) -> str:
    async with factory() as session:
        owner = User(
            email=f"p-{uuid.uuid4().hex[:6]}@test.local",
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role="staff",
            status="active",
            profile={},
        )
        session.add(owner)
        await session.flush()
        item = PantryItem(
            name="대홍포", kind="tea", remaining_pct=50, quantity=1, updated_by=owner.id
        )
        session.add(item)
        await session.commit()
        return str(item.id)


def _body(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "start_date": "2026-12-13",
        "kind": "다회",
        "title": "기말 다회",
        "place": "동아리방",
        "attendees": 12,
        "note": "보이차부터 마셨다.",
        "tastes": ["흙향", "부드러움"],
        "teas": [
            {"name": "숙차", "family": "보이차"},
            {"name": "동방미인", "family": "우롱"},
        ],
    }
    body.update(overrides)
    return body


# Semester rule — the same as core.clock (Mar–Aug = 1, Sep–Feb = 2).
# 학기 규칙 — core.clock과 같다 (3–8월 1학기, 9–2월 2학기).
@pytest.mark.parametrize(
    ("day", "semester"),
    [
        (date(2026, 2, 28), "2025-2"),
        (date(2026, 3, 1), "2026-1"),
        (date(2026, 8, 31), "2026-1"),
        (date(2026, 9, 1), "2026-2"),
        (date(2027, 1, 15), "2026-2"),
    ],
)
def test_semester_of(day: date, semester: str) -> None:
    assert semester_of(day) == semester


def test_semester_range_ends_on_leap_day() -> None:
    assert semester_range("2027-2") == (date(2027, 9, 1), date(2028, 2, 29))
    assert semester_range("2026-1") == (date(2026, 3, 1), date(2026, 8, 31))
    with pytest.raises(ValueError):
        semester_range("2026-3")


async def test_members_read_but_cannot_write(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    member = await _headers(factory, "member")
    assert (await client.post("/activities", json=_body(), headers=staff)).status_code == 201

    listed = await client.get("/activities", headers=member)
    assert listed.status_code == 200
    assert [a["title"] for a in listed.json()["activities"]] == ["기말 다회"]

    refused = await client.post("/activities", json=_body(), headers=member)
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "forbidden_role"
    activity_id = listed.json()["activities"][0]["id"]
    assert (
        await client.put(f"/activities/{activity_id}", json=_body(), headers=member)
    ).status_code == 403
    assert (await client.delete(f"/activities/{activity_id}", headers=member)).status_code == 403


async def test_signed_out_gets_401(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness
    assert (await client.get("/activities")).status_code == 401
    assert (await client.post("/activities", json=_body())).status_code == 401


async def test_create_keeps_tea_order_and_returns_no_names(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "president")
    created = await client.post("/activities", json=_body(), headers=staff)
    assert created.status_code == 201
    activity = created.json()["activity"]
    assert activity["semester"] == "2026-2"
    assert [t["name"] for t in activity["teas"]] == ["숙차", "동방미인"]
    assert all(t["in_pantry"] is False for t in activity["teas"])
    assert activity["tastes"] == ["흙향", "부드러움"]
    # No person appears anywhere in the record (ADR-039).
    # 기록 어디에도 사람이 나오지 않는다 (ADR-039).
    assert "updated_by" not in activity
    assert "테스트" not in created.text


async def test_pantry_link_is_read_only_and_survives_delete(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    item_id = await _pantry_item(factory)
    body = _body(teas=[{"pantry_item_id": item_id, "name": "대홍포", "family": "우롱"}])
    activity = (await client.post("/activities", json=body, headers=staff)).json()["activity"]
    assert activity["teas"][0] == {
        "pantry_item_id": item_id,
        "name": "대홍포",
        "family": "우롱",
        "in_pantry": True,
    }
    # Recording a tea never changes stock.
    # 차를 기록해도 재고는 바뀌지 않는다.
    pantry = (await client.get("/pantry", headers=staff)).json()["items"][0]
    assert pantry["remaining_pct"] == 50

    assert (await client.delete(f"/pantry/{item_id}", headers=staff)).status_code == 204
    after = (await client.get("/activities", headers=staff)).json()["activities"][0]["teas"][0]
    assert after["name"] == "대홍포"
    assert after["in_pantry"] is False


async def test_unknown_pantry_item_is_refused(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    body = _body(teas=[{"pantry_item_id": str(uuid.uuid4()), "name": "없는 차", "family": "녹차"}])
    response = await client.post("/activities", json=body, headers=staff)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "pantry_item_not_found"


@pytest.mark.parametrize(
    "overrides",
    [
        {"end_date": "2026-12-12"},
        {"kind": "회식"},
        {"title": "가" * 61},
        {"title": "   "},
        {"tastes": ["맛있음"]},
        {"attendees": 301},
        {"teas": [{"name": "녹차", "family": "녹차"}] * (MAX_TEAS + 1)},
        {"teas": [{"name": "녹차", "family": "말차"}]},
    ],
)
async def test_bad_input_is_refused(api_harness: ApiHarness, overrides: dict[str, Any]) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    assert (
        await client.post("/activities", json=_body(**overrides), headers=staff)
    ).status_code == 422


async def test_same_day_end_is_dropped_and_repeated_tastes_once(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    body = _body(end_date="2026-12-13", tastes=["단맛", "단맛", "산미"], place="  ")
    activity = (await client.post("/activities", json=body, headers=staff)).json()["activity"]
    assert activity["end_date"] is None
    assert activity["tastes"] == ["단맛", "산미"]
    assert activity["place"] is None


async def test_update_replaces_teas_and_delete_removes(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    activity_id = (await client.post("/activities", json=_body(), headers=staff)).json()[
        "activity"
    ]["id"]

    updated = await client.put(
        f"/activities/{activity_id}",
        json=_body(title="동방투어", kind="동방투어", end_date="2026-12-15", teas=[]),
        headers=staff,
    )
    assert updated.status_code == 200
    got = updated.json()["activity"]
    assert (got["title"], got["end_date"], got["teas"]) == ("동방투어", "2026-12-15", [])

    assert (await client.delete(f"/activities/{activity_id}", headers=staff)).status_code == 204
    assert (await client.get("/activities", headers=staff)).json()["activities"] == []
    missing = await client.put(f"/activities/{activity_id}", json=_body(), headers=staff)
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "activity_not_found"


async def test_filters_by_semester_and_kind(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    for start, kind, title in [
        ("2026-02-27", "MT", "겨울 MT"),
        ("2026-03-02", "총회", "개강총회"),
        ("2026-04-11", "카페탐방", "카페탐방 1"),
        ("2026-09-20", "티 세미나", "동양차 세미나"),
    ]:
        assert (
            await client.post(
                "/activities", json=_body(start_date=start, kind=kind, title=title), headers=staff
            )
        ).status_code == 201

    spring = (await client.get("/activities?semester=2026-1", headers=staff)).json()["activities"]
    assert [a["title"] for a in spring] == ["카페탐방 1", "개강총회"]
    cafe = (await client.get("/activities?kind=카페탐방", headers=staff)).json()["activities"]
    assert [a["title"] for a in cafe] == ["카페탐방 1"]
    assert (await client.get("/activities?semester=2026-9", headers=staff)).status_code == 422

    semesters = (await client.get("/activities/semesters", headers=staff)).json()
    expected = {"2026-2", "2026-1", "2025-2", semesters["current"]}
    assert semesters["semesters"] == sorted(
        expected, key=lambda s: tuple(int(p) for p in s.split("-")), reverse=True
    )


async def test_retired_taste_words_are_skipped(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    staff = await _headers(factory, "staff")
    activity_id = (await client.post("/activities", json=_body(), headers=staff)).json()[
        "activity"
    ]["id"]
    async with factory() as session:
        activity = await session.get(Activity, uuid.UUID(activity_id))
        assert activity is not None
        activity.tastes = ["흙향", "옛날단어"]
        await session.commit()
    listed = (await client.get("/activities", headers=staff)).json()["activities"][0]
    assert listed["tastes"] == ["흙향"]
