"""Daily question budget: failed answers are free; owner and president have no cap.

일일 질문 한도: 실패한 답은 세지 않는다. owner와 president는 한도가 없다.
"""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.quota import remaining_today
from api.app.core.security import hash_password
from api.app.db.models import ChatSession, Message, User
from api.tests.conftest import ApiHarness


async def _user(factory: async_sessionmaker[AsyncSession], role: str = "staff") -> User:
    async with factory() as session:
        user = User(
            email=f"{role}@test.local",
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
        return user


async def _turn(
    factory: async_sessionmaker[AsyncSession], user: User, answer_status: str | None
) -> None:
    """One question asked today; its answer row has `answer_status` (None = no answer row).

    오늘 한 질문 하나. 답변 행 상태는 `answer_status` (None이면 답변 행 없음).
    """
    async with factory() as session:
        chat = ChatSession(user_id=user.id, title="합성", status="active", meta={})
        session.add(chat)
        await session.flush()
        session.add(
            Message(session_id=chat.id, user_id=user.id, role="user", content="q", sequence_no=1)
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
