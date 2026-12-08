"""Schema rules for per-account limits and the one-row quota settings.

계정별 한도와 한 행짜리 한도 설정의 스키마 규칙.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.db.models import QuotaSettings, User
from api.tests.conftest import ApiHarness


def _user(**fields: object) -> User:
    return User(
        email=f"u-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="x",  # pragma: allowlist secret
        name="부원",
        role="member",
        status="active",
        profile={},
        **fields,
    )


async def _commit(factory: async_sessionmaker[AsyncSession], row: object) -> None:
    async with factory() as session:
        session.add(row)
        await session.commit()


async def test_accounts_start_on_their_role_default(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    user = _user()
    await _commit(factory, user)
    assert (user.quota_unlimited, user.daily_limit_override, user.quota_reset_at) == (
        False,
        None,
        None,
    )


@pytest.mark.parametrize("limit", [1, 999])
async def test_custom_limits_within_range_are_kept(api_harness: ApiHarness, limit: int) -> None:
    _, factory, _ = api_harness
    user = _user(daily_limit_override=limit)
    await _commit(factory, user)
    assert user.daily_limit_override == limit


@pytest.mark.parametrize("limit", [0, 1000])
async def test_custom_limits_out_of_range_are_rejected(api_harness: ApiHarness, limit: int) -> None:
    _, factory, _ = api_harness
    with pytest.raises(IntegrityError):
        await _commit(factory, _user(daily_limit_override=limit))


async def test_quota_settings_is_a_single_row(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    first = QuotaSettings()
    await _commit(factory, first)
    assert (first.id, first.limits_enabled, first.reset_all_at) == (1, True, None)
    with pytest.raises(IntegrityError):
        await _commit(factory, QuotaSettings(id=2))
