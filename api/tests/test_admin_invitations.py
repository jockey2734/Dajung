"""Invitation administration API integration tests.

통과번호 관리 API 통합 테스트.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import InvitationCode, User
from api.app.invitations import InvitationDaysError, check_days
from api.tests.conftest import ApiHarness


async def _seed_user(
    factory: async_sessionmaker[AsyncSession], *, email: str, role: str
) -> tuple[User, dict[str, str]]:
    user = User(
        email=email,
        password_hash=hash_password("admin-password"),  # pragma: allowlist secret
        name="합성 관리자",
        role=role,
        status="active",
        expires_at=None if role == "owner" else datetime.now(UTC) + timedelta(days=180),
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    token = create_access_token(user.id, user.email, user.role)
    return user, {"Authorization": f"Bearer {token}"}


async def test_staff_cannot_manage_invitations(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="staff@example.com", role="staff")

    response = await client.get("/admin/invitations", headers=headers)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "admin_required"


async def test_created_code_is_returned_once_and_allows_signup(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")

    created = await client.post(
        "/admin/invitations",
        headers=headers,
        json={"role": "staff", "note": "신규 운영진", "days": 7},
    )

    assert created.status_code == 201
    code = created.json()["code"]
    assert code
    assert created.text.count(code) == 1

    listed = await client.get("/admin/invitations", headers=headers)
    assert listed.status_code == 200
    assert code not in listed.text
    assert listed.json()[0]["status"] == "활성"

    signup = await client.post(
        "/auth/signup",
        json={
            "email": "new@example.com",
            "password": "signup-password",  # pragma: allowlist secret
            "name": "신규 운영진",
            "invitation_code": code,
        },
    )
    assert signup.status_code == 201


async def test_revoke_expires_without_deleting_invitation(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")
    created = await client.post(
        "/admin/invitations", headers=headers, json={"role": "staff", "days": 7}
    )
    invitation_id = created.json()["id"]
    code = created.json()["code"]

    revoked = await client.post(f"/admin/invitations/{invitation_id}/revoke", headers=headers)

    assert revoked.status_code == 200
    assert revoked.json()["status"] == "만료"
    async with factory() as session:
        rows = (await session.execute(select(InvitationCode))).scalars().all()
        assert len(rows) == 1

    signup = await client.post(
        "/auth/signup",
        json={
            "email": "blocked@example.com",
            "password": "signup-password",  # pragma: allowlist secret
            "name": "차단 대상",
            "invitation_code": code,
        },
    )
    assert signup.status_code == 400


async def test_revoke_unknown_id_returns_404(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")

    response = await client.post(
        "/admin/invitations/11111111-1111-1111-1111-111111111111/revoke",
        headers=headers,
    )

    assert response.status_code == 404


@pytest.mark.parametrize(
    ("role", "days", "ok"),
    [
        ("staff", 0, False),
        ("staff", 1, True),
        ("staff", 14, True),
        ("staff", 15, False),
        ("member", 0, False),
        ("member", 1, True),
        ("member", 30, True),
        ("member", 31, False),
        ("president", 7, False),
    ],
)
def test_days_must_fit_the_role(role: str, days: int, ok: bool) -> None:
    if ok:
        check_days(role, days)
    else:
        with pytest.raises(InvitationDaysError):
            check_days(role, days)


async def test_out_of_range_days_are_refused(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")

    response = await client.post(
        "/admin/invitations", headers=headers, json={"role": "staff", "days": 15}
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_days"
    async with factory() as session:
        assert (await session.execute(select(InvitationCode))).scalars().all() == []


async def test_a_code_needs_a_role(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")

    response = await client.post("/admin/invitations", headers=headers, json={"days": 7})

    assert response.status_code == 422


async def test_member_code_lists_its_role_and_signups(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")
    created = await client.post(
        "/admin/invitations", headers=headers, json={"role": "member", "days": 30}
    )
    assert created.status_code == 201
    assert created.json()["role"] == "member"
    code = created.json()["code"]
    for email in ("a@example.com", "b@example.com"):
        signup = await client.post(
            "/auth/signup",
            json={
                "email": email,
                "password": "signup-password",  # pragma: allowlist secret
                "name": "일반 부원",
                "invitation_code": code,
            },
        )
        assert signup.status_code == 201

    listed = (await client.get("/admin/invitations", headers=headers)).json()
    assert (listed[0]["role"], listed[0]["signups"], listed[0]["status"]) == ("member", 2, "활성")
    assert listed[0]["signup_names"] == [
        {"name": "일반 부원", "nickname": None},
        {"name": "일반 부원", "nickname": None},
    ]


async def test_signup_names_cover_old_single_use_codes_and_skip_deleted(
    api_harness: ApiHarness,
) -> None:
    """Names come from invitation_id or, for old codes, used_by; deleted accounts drop out.

    이름은 invitation_id에서, 옛 코드는 used_by에서 온다. 삭제된 계정은 빠진다.
    """
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@example.com", role="owner")
    old_user, _ = await _seed_user(factory, email="old@example.com", role="staff")
    gone_user, _ = await _seed_user(factory, email="gone@example.com", role="member")
    async with factory() as session:
        old = InvitationCode(
            code_hash="a" * 64,
            role="staff",
            expires_at=datetime.now(UTC) + timedelta(days=1),
            used_at=datetime.now(UTC),
            used_by=old_user.id,
        )
        reusable = InvitationCode(
            code_hash="b" * 64, role="member", expires_at=datetime.now(UTC) + timedelta(days=1)
        )
        session.add_all([old, reusable])
        await session.flush()
        gone = await session.get(User, gone_user.id)
        assert gone is not None
        gone.invitation_id = reusable.id
        gone.status = "deleted"
        await session.commit()
        old_id, reusable_id = str(old.id), str(reusable.id)

    listed = {
        row["id"]: row for row in (await client.get("/admin/invitations", headers=headers)).json()
    }

    assert listed[old_id]["signup_names"] == [{"name": "합성 관리자", "nickname": None}]
    assert (listed[reusable_id]["signups"], listed[reusable_id]["signup_names"]) == (1, [])
