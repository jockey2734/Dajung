"""Daily question budget: failed answers are free; owner and president have no cap.

일일 질문 한도: 실패한 답은 세지 않는다. owner와 president는 한도가 없다.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.quota import (
    QuotaState,
    effective_limit,
    limit_source,
    quota_status,
    remaining_today,
    usage_today,
)
from api.app.core.security import hash_password
from api.app.db.models import ChatSession, Message, QuotaSettings, User
from api.tests.conftest import ApiHarness

# Times are pinned from KST midnight: SQLite's now() keeps whole seconds only.
# 시각은 KST 자정 기준으로 고정한다: SQLite의 now()는 초 단위까지만 남긴다.
_DAY_START = (
    datetime.now(ZoneInfo("Asia/Seoul"))
    .replace(hour=0, minute=0, second=0, microsecond=0)
    .astimezone(UTC)
)


def _at(seconds: int) -> datetime:
    return _DAY_START + timedelta(seconds=seconds)


async def _user(
    factory: async_sessionmaker[AsyncSession], role: str = "staff", **fields: object
) -> User:
    async with factory() as session:
        user = User(
            email=f"{role}-{len(fields)}-{id(fields)}@test.local",
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role=role,
            status="active",
            profile={},
            **fields,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
        return user


async def _turn(
    factory: async_sessionmaker[AsyncSession],
    user: User,
    answer_status: str | None,
    at: datetime | None = None,
) -> None:
    """One question asked today; its answer row has `answer_status` (None = no answer row).

    오늘 한 질문 하나. 답변 행 상태는 `answer_status` (None이면 답변 행 없음).
    """
    async with factory() as session:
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
                **({"created_at": at} if at is not None else {}),
            )
        )
        if answer_status is not None:
            session.add(
                Message(
                    session_id=chat.id,
                    user_id=None,
                    role="assistant",
                    content="",
                    sequence_no=2,
                    status=answer_status,
                )
            )
        await session.commit()


async def _remaining(factory: async_sessionmaker[AsyncSession], user: User) -> int | None:
    async with factory() as session:
        return await remaining_today(session, user)


async def test_failed_answers_do_not_count(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 5)
    user = await _user(factory)
    await _turn(factory, user, "completed")
    await _turn(factory, user, "failed")
    await _turn(factory, user, "failed")
    assert await _remaining(factory, user) == 4


async def test_answers_in_progress_and_lone_questions_count(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A question still being answered counts, so two tabs cannot dodge the cap.
    # 답을 쓰는 중인 질문도 센다 — 탭 두 개로 한도를 피하지 못하게.
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 5)
    user = await _user(factory)
    await _turn(factory, user, "streaming")
    await _turn(factory, user, None)
    assert await _remaining(factory, user) == 3


@pytest.mark.parametrize("role", ["owner", "president"])
async def test_owner_and_president_have_no_cap(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, role: str
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 1)
    user = await _user(factory, role)
    await _turn(factory, user, "completed")
    assert await _remaining(factory, user) is None


async def test_staff_keeps_the_cap(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 2)
    user = await _user(factory)
    await _turn(factory, user, "completed")
    await _turn(factory, user, "completed")
    assert await _remaining(factory, user) == 0


async def test_member_has_its_own_smaller_cap(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "member_daily_chat_limit", 5)
    user = await _user(factory, "member")
    await _turn(factory, user, "completed")
    assert await _remaining(factory, user) == 4


# --- admin quota controls (2026-12-08) ---
# --- 관리자 한도 조절 (2026-12-08) ---


@pytest.mark.parametrize(
    ("role", "unlimited", "override", "enabled", "limit", "source"),
    [
        ("staff", False, None, True, 20, "role"),
        ("member", False, None, True, 5, "role"),
        ("president", False, None, True, None, "role"),
        ("member", False, 12, True, 12, "custom"),
        ("president", False, 12, True, 12, "custom"),
        ("member", True, 12, True, None, "unlimited"),
        ("owner", False, 12, True, None, "unlimited"),
        ("member", False, 12, False, None, "global_off"),
    ],
)
def test_limit_precedence(
    monkeypatch: pytest.MonkeyPatch,
    role: str,
    unlimited: bool,
    override: int | None,
    enabled: bool,
    limit: int | None,
    source: str,
) -> None:
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    monkeypatch.setattr(settings, "member_daily_chat_limit", 5)
    user = User(role=role, quota_unlimited=unlimited, daily_limit_override=override)
    state = QuotaState(limits_enabled=enabled)
    assert (effective_limit(user, state), limit_source(user, state)) == (limit, source)


async def _set_reset_all(factory: async_sessionmaker[AsyncSession], at: datetime) -> None:
    async with factory() as session:
        session.add(QuotaSettings(reset_all_at=at))
        await session.commit()


async def test_resetting_one_account_counts_only_later_questions(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    user = await _user(factory, quota_reset_at=_at(3))
    for second in (1, 2, 4):
        await _turn(factory, user, "completed", at=_at(second))
    assert await _remaining(factory, user) == 19


async def test_resetting_everyone_counts_only_later_questions(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    await _set_reset_all(factory, _at(3))
    user = await _user(factory)
    for second in (1, 2, 4):
        await _turn(factory, user, "completed", at=_at(second))
    assert await _remaining(factory, user) == 19


async def test_the_later_reset_wins(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    await _set_reset_all(factory, _at(3))
    user = await _user(factory, quota_reset_at=_at(5))
    for second in (4, 6):
        await _turn(factory, user, "completed", at=_at(second))
    assert await _remaining(factory, user) == 19


async def test_turning_limits_off_lifts_every_cap(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    async with factory() as session:
        session.add(QuotaSettings(limits_enabled=False))
        await session.commit()
    user = await _user(factory, "member", daily_limit_override=1)
    await _turn(factory, user, "completed")
    assert await _remaining(factory, user) is None


async def test_a_custom_number_replaces_the_role_default(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    user = await _user(factory, "member", daily_limit_override=2)
    await _turn(factory, user, "completed")
    async with factory() as session:
        status = await quota_status(session, user)
    assert (status.limit, status.used, status.remaining) == (2, 1, 1)


async def test_usage_today_counts_each_account_from_its_own_start(
    api_harness: ApiHarness,
) -> None:
    _, factory, _ = api_harness
    plain = await _user(factory, "staff")
    reset = await _user(factory, "member", quota_reset_at=_at(3))
    for user in (plain, reset):
        for second in (1, 2, 4):
            await _turn(factory, user, "completed", at=_at(second))
    await _turn(factory, plain, "failed", at=_at(5))
    async with factory() as session:
        counts = await usage_today(session, [plain, reset], QuotaState())
    assert counts == {plain.id: 3, reset.id: 1}
