"""Admin quota controls over HTTP, with synthetic accounts only.

합성 계정만 쓰는 관리자 한도 조절 HTTP 테스트.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.tests.conftest import ApiHarness

# One second after KST midnight: today, and before any reset the test makes.
# KST 자정 1초 뒤: 오늘이면서, 테스트가 하는 어떤 초기화보다도 앞선다.
_EARLY_TODAY = (
    datetime.now(ZoneInfo("Asia/Seoul"))
    .replace(hour=0, minute=0, second=1, microsecond=0)
    .astimezone(UTC)
)


async def _seed(
    factory: async_sessionmaker[AsyncSession], role: str, status: str = "active"
) -> User:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:6]}@example.com",
        password_hash=hash_password("pw12345678"),  # pragma: allowlist secret
        name=f"{role} 계정",
        role=role,
        status=status,
        expires_at=None if role == "owner" else datetime.now(UTC) + timedelta(days=30),
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return user


async def _ask(factory: async_sessionmaker[AsyncSession], user: User, times: int) -> None:
    async with factory() as session:
        for _ in range(times):
            chat = ChatSession(user_id=user.id, title="합성", status="active", meta={})
            session.add(chat)
            await session.flush()
            session.add(
                Message(
                    session_id=chat.id,
                    user_id=user.id,
                    role="user",
                    content="q",
                    sequence_no=1,
                    created_at=_EARLY_TODAY,
                )
            )
        await session.commit()


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


def _rows(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {row["user_id"]: row for row in body["users"]}


@pytest.fixture(autouse=True)
def _role_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    monkeypatch.setattr(settings, "member_daily_chat_limit", 5)


@pytest.mark.parametrize("role", ["staff", "member"])
async def test_only_owner_and_president_see_quotas(api_harness: ApiHarness, role: str) -> None:
    client, factory, _ = api_harness
    user = await _seed(factory, role)
    response = await client.get("/admin/quota", headers=_headers(user))
    assert response.status_code == 403


async def test_president_sees_each_account_with_its_use_and_limit(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    president = await _seed(factory, "president")
    member = await _seed(factory, "member")
    gone = await _seed(factory, "member", status="deleted")
    await _ask(factory, member, 2)

    response = await client.get("/admin/quota", headers=_headers(president))

    assert response.status_code == 200
    body = response.json()
    assert (body["limits_enabled"], body["reset_all_at"]) == (True, None)
    rows = _rows(body)
    assert str(gone.id) not in rows
    assert rows[str(member.id)] == {
        "user_id": str(member.id),
        "name": "member 계정",
        "nickname": None,
        "role": "member",
        "status": "active",
        "used_today": 2,
        "limit": 5,
        "remaining": 3,
        "source": "role",
        "unlimited": False,
        "daily_limit_override": None,
    }
    assert (rows[str(owner.id)]["limit"], rows[str(owner.id)]["source"]) == (None, "unlimited")


async def test_overview_carries_the_role_defaults_from_config(api_harness: ApiHarness) -> None:
    """The tab shows each role's default read-only, straight from settings (2026-12-13).

    탭은 역할별 기본 한도를 설정값 그대로 읽기 전용으로 보인다 (2026-12-13).
    """
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")

    body = (await client.get("/admin/quota", headers=_headers(owner))).json()

    assert body["role_limits"] == {
        "owner": None,
        "president": None,
        "staff": settings.daily_chat_limit,
        "member": settings.member_daily_chat_limit,
    }


async def test_turning_limits_off_and_on(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    member = await _seed(factory, "member")

    off = await client.patch(
        "/admin/quota/settings", json={"limits_enabled": False}, headers=_headers(owner)
    )
    assert off.status_code == 200
    row = _rows(off.json())[str(member.id)]
    assert (off.json()["limits_enabled"], row["limit"], row["source"]) == (
        False,
        None,
        "global_off",
    )

    on = await client.patch(
        "/admin/quota/settings", json={"limits_enabled": True}, headers=_headers(owner)
    )
    assert _rows(on.json())[str(member.id)]["limit"] == 5


async def test_resetting_everyone_gives_back_todays_questions(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    staff = await _seed(factory, "staff")
    member = await _seed(factory, "member")
    await _ask(factory, staff, 3)
    await _ask(factory, member, 2)

    response = await client.post("/admin/quota/reset", headers=_headers(owner))

    assert response.status_code == 200
    rows = _rows(response.json())
    assert (rows[str(staff.id)]["used_today"], rows[str(member.id)]["used_today"]) == (0, 0)
    assert response.json()["reset_all_at"] is not None


async def test_resetting_one_account_leaves_the_others(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    staff = await _seed(factory, "staff")
    member = await _seed(factory, "member")
    await _ask(factory, staff, 3)
    await _ask(factory, member, 2)

    response = await client.post(f"/admin/quota/users/{member.id}/reset", headers=_headers(owner))

    assert response.status_code == 200
    rows = _rows(response.json())
    assert (rows[str(staff.id)]["used_today"], rows[str(member.id)]["used_today"]) == (3, 0)


@pytest.mark.parametrize(
    ("payload", "limit", "source"),
    [
        ({"unlimited": False, "daily_limit": 7}, 7, "custom"),
        ({"unlimited": True, "daily_limit": None}, None, "unlimited"),
        ({"unlimited": False, "daily_limit": None}, 5, "role"),
    ],
)
async def test_setting_an_account_limit(
    api_harness: ApiHarness, payload: dict[str, Any], limit: int | None, source: str
) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    member = await _seed(factory, "member")

    response = await client.patch(
        f"/admin/quota/users/{member.id}", json=payload, headers=_headers(owner)
    )

    assert response.status_code == 200
    row = _rows(response.json())[str(member.id)]
    assert (row["limit"], row["source"], row["unlimited"]) == (limit, source, payload["unlimited"])


@pytest.mark.parametrize("daily_limit", [0, 1000])
async def test_account_limits_stay_within_1_to_999(
    api_harness: ApiHarness, daily_limit: int
) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    member = await _seed(factory, "member")
    response = await client.patch(
        f"/admin/quota/users/{member.id}",
        json={"unlimited": False, "daily_limit": daily_limit},
        headers=_headers(owner),
    )
    assert response.status_code == 422


async def test_the_owner_account_cannot_be_limited_or_reset(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    president = await _seed(factory, "president")
    limit = await client.patch(
        f"/admin/quota/users/{owner.id}",
        json={"unlimited": False, "daily_limit": 3},
        headers=_headers(president),
    )
    reset = await client.post(f"/admin/quota/users/{owner.id}/reset", headers=_headers(president))
    assert (limit.status_code, limit.json()["error"]["code"]) == (422, "quota_invalid")
    assert (reset.status_code, reset.json()["error"]["code"]) == (422, "quota_invalid")


async def test_unknown_or_deleted_accounts_are_not_found(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _seed(factory, "owner")
    gone = await _seed(factory, "member", status="deleted")
    for user_id in (uuid.uuid4(), gone.id):
        response = await client.post(f"/admin/quota/users/{user_id}/reset", headers=_headers(owner))
        assert (response.status_code, response.json()["error"]["code"]) == (404, "user_not_found")
