"""Admins move accounts between 집행부 and 일반 부원 (ADR-034).

관리자가 계정을 집행부와 일반 부원 사이에서 옮긴다 (ADR-034).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.account_term import ACCOUNT_TERM_MONTHS, add_months, to_utc
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import RoleChange, User
from api.tests.conftest import ApiHarness


async def _seed(
    factory: async_sessionmaker[AsyncSession], role: str, expires_at: datetime | None = None
) -> tuple[User, dict[str, str]]:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=hash_password("pw12345678"),
        name=role,
        role=role,
        status="active",
        profile={},
        expires_at=expires_at,
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return user, {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


def _soon() -> datetime:
    return datetime.now(UTC) + timedelta(days=30)


async def _stored(factory: async_sessionmaker[AsyncSession], user: User) -> User:
    async with factory() as session:
        stored = await session.get(User, user.id)
        assert stored is not None
        return stored


async def _changes(factory: async_sessionmaker[AsyncSession]) -> list[RoleChange]:
    async with factory() as session:
        return list((await session.execute(select(RoleChange))).scalars().all())


@pytest.mark.parametrize("actor_role", ["owner", "president"])
async def test_admin_promotes_a_member_with_a_default_term(
    api_harness: ApiHarness, actor_role: str
) -> None:
    client, factory, _ = api_harness
    actor, headers = await _seed(factory, actor_role)
    member, _ = await _seed(factory, "member")

    response = await client.post(
        f"/admin/users/{member.id}/role", headers=headers, json={"role": "staff"}
    )

    assert response.status_code == 200
    assert response.json()["role"] == "staff"
    stored = await _stored(factory, member)
    assert stored.expires_at is not None
    expected = add_months(datetime.now(UTC), ACCOUNT_TERM_MONTHS)
    assert abs((to_utc(stored.expires_at) - expected).total_seconds()) < 5
    [change] = await _changes(factory)
    assert (change.from_role, change.to_role, change.reason, change.actor_id) == (
        "member",
        "staff",
        "promoted",
        actor.id,
    )


async def test_promotion_takes_a_chosen_term(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")
    member, _ = await _seed(factory, "member")
    end = datetime.now(UTC) + timedelta(days=90)

    response = await client.post(
        f"/admin/users/{member.id}/role",
        headers=headers,
        json={"role": "staff", "expires_at": end.isoformat()},
    )

    assert response.status_code == 200
    stored = await _stored(factory, member)
    assert stored.expires_at is not None
    assert abs((to_utc(stored.expires_at) - end).total_seconds()) < 1


async def test_admin_demotes_staff_early(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")
    staff, _ = await _seed(factory, "staff", _soon())

    response = await client.post(
        f"/admin/users/{staff.id}/role", headers=headers, json={"role": "member"}
    )

    assert response.status_code == 200
    stored = await _stored(factory, staff)
    assert (stored.role, stored.expires_at) == ("member", None)
    [change] = await _changes(factory)
    assert change.reason == "demoted"


async def test_promotion_refuses_a_past_term(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")
    member, _ = await _seed(factory, "member")
    past = datetime.now(UTC) - timedelta(days=1)

    response = await client.post(
        f"/admin/users/{member.id}/role",
        headers=headers,
        json={"role": "staff", "expires_at": past.isoformat()},
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_term"
    assert (await _stored(factory, member)).role == "member"
    assert await _changes(factory) == []


@pytest.mark.parametrize(
    ("target_role", "to_role"),
    [("owner", "member"), ("president", "member"), ("member", "member"), ("staff", "staff")],
)
async def test_only_staff_and_member_swap(
    api_harness: ApiHarness, target_role: str, to_role: str
) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")
    target, _ = await _seed(factory, target_role, _soon() if target_role == "staff" else None)

    response = await client.post(
        f"/admin/users/{target.id}/role", headers=headers, json={"role": to_role}
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_role_change"
    assert await _changes(factory) == []


async def test_unknown_account_is_404(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")

    response = await client.post(
        f"/admin/users/{uuid.uuid4()}/role", headers=headers, json={"role": "staff"}
    )

    assert response.status_code == 404


@pytest.mark.parametrize("actor_role", ["staff", "member"])
async def test_non_admins_cannot_change_roles(api_harness: ApiHarness, actor_role: str) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, actor_role, _soon() if actor_role == "staff" else None)
    member, _ = await _seed(factory, "member")

    response = await client.post(
        f"/admin/users/{member.id}/role", headers=headers, json={"role": "staff"}
    )

    assert response.status_code == 403
    assert (await _stored(factory, member)).role == "member"


async def test_members_have_no_term_to_edit(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")
    member, _ = await _seed(factory, "member")

    response = await client.patch(
        f"/admin/users/{member.id}", headers=headers, json={"expires_at": _soon().isoformat()}
    )

    assert response.status_code == 422
    assert (await _stored(factory, member)).expires_at is None


async def test_promotion_drops_the_member_pantry_grant(api_harness: ApiHarness) -> None:
    # A later demotion must not silently bring the grant back (ADR-034 amendment).
    # 나중에 강등돼도 권한이 몰래 되살아나지 않아야 한다 (ADR-034 개정).
    client, factory, _ = api_harness
    _, headers = await _seed(factory, "owner")
    member, _ = await _seed(factory, "member")
    async with factory() as session:
        stored = await session.get(User, member.id)
        assert stored is not None
        stored.can_edit_pantry = True
        await session.commit()

    promoted = await client.post(
        f"/admin/users/{member.id}/role", headers=headers, json={"role": "staff"}
    )
    demoted = await client.post(
        f"/admin/users/{member.id}/role", headers=headers, json={"role": "member"}
    )

    assert promoted.status_code == 200
    assert demoted.status_code == 200
    assert (await _stored(factory, member)).can_edit_pantry is False
