"""Schema rules for the normal member role and the role change audit (ADR-034).

일반 부원 역할과 역할 변경 감사의 스키마 규칙 (ADR-034).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.db.models import InvitationCode, RoleChange, User
from api.tests.conftest import ApiHarness


async def _add_user(factory: async_sessionmaker[AsyncSession], role: str) -> User:
    async with factory() as session:
        user = User(
            email=f"{role}@test.local",
            password_hash="x",  # pragma: allowlist secret
            name="부원",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        return user


async def test_member_is_a_valid_role(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    user = await _add_user(factory, "member")
    assert user.role == "member"


async def test_unknown_roles_are_rejected(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    with pytest.raises(IntegrityError):
        await _add_user(factory, "guest")


@pytest.mark.parametrize("reason", ["term_expired", "promoted", "demoted"])
async def test_role_change_keeps_its_reason(api_harness: ApiHarness, reason: str) -> None:
    _, factory, _ = api_harness
    user = await _add_user(factory, "member")
    async with factory() as session:
        session.add(RoleChange(user_id=user.id, from_role="staff", to_role="member", reason=reason))
        await session.commit()


async def test_role_change_rejects_unknown_reasons(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    user = await _add_user(factory, "member")
    async with factory() as session:
        session.add(RoleChange(user_id=user.id, from_role="staff", to_role="member", reason="whim"))
        with pytest.raises(IntegrityError):
            await session.commit()


def _tomorrow() -> datetime:
    return datetime.now(UTC) + timedelta(days=1)


async def test_invitation_code_role_defaults_to_staff(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    async with factory() as session:
        code = InvitationCode(code_hash="a" * 64, expires_at=_tomorrow())
        session.add(code)
        await session.commit()
        assert code.role == "staff"


async def test_invitation_code_rejects_other_roles(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    async with factory() as session:
        session.add(InvitationCode(code_hash="b" * 64, role="president", expires_at=_tomorrow()))
        with pytest.raises(IntegrityError):
            await session.commit()


async def test_user_remembers_its_invitation(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    async with factory() as session:
        code = InvitationCode(code_hash="c" * 64, role="member", expires_at=_tomorrow())
        session.add(code)
        await session.flush()
        user = User(
            email="joined@test.local",
            password_hash="x",  # pragma: allowlist secret
            name="부원",
            role="member",
            status="active",
            profile={},
            invitation_id=code.id,
        )
        session.add(user)
        await session.commit()
        assert user.invitation_id == code.id
