"""Note-suggestion inputs: who and what is read (note-suggestions design §2).

노트 제안 재료: 누구의 무엇을 읽는가 (노트 제안 설계 §2).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import hash_password
from api.app.db.models import ChatSession, Feedback, Message, PrivacyConsent, User
from api.app.suggestions.collect import collect_turns
from api.tests.conftest import ApiHarness

WEEK_AGO = datetime.now(UTC) - timedelta(days=7)


async def _user(factory: async_sessionmaker[AsyncSession], role: str) -> User:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:6]}@example.com",
        password_hash=hash_password("pw12345678"),
        name=f"{role} 사람",
        role=role,
        status="active",
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return user


async def _turn(
    factory: async_sessionmaker[AsyncSession],
    owner: User,
    question: str,
    *,
    meta: dict[str, Any] | None = None,
    status: str = "completed",
    chat_status: str = "active",
    when: datetime | None = None,
) -> Message:
    chat = ChatSession(user_id=owner.id, title="t", status=chat_status)
    async with factory() as session:
        session.add(chat)
        await session.flush()
        session.add(
            Message(
                session_id=chat.id, user_id=owner.id, role="user", content=question, sequence_no=1
            )
        )
        answer = Message(
            session_id=chat.id,
            role="assistant",
            content="AI가 쓴 답",
            sequence_no=2,
            status=status,
            meta=meta or {},
        )
        if when is not None:
            answer.created_at = when
        session.add(answer)
        await session.commit()
        await session.refresh(answer)
    return answer


async def _rate(
    factory: async_sessionmaker[AsyncSession],
    user: User,
    answer: Message,
    rating: int,
    comment: str | None,
) -> None:
    async with factory() as session:
        session.add(Feedback(message_id=answer.id, user_id=user.id, rating=rating, comment=comment))
        await session.commit()


async def _collect(
    factory: async_sessionmaker[AsyncSession], consent: str | None = None
) -> list[Any]:
    async with factory() as session:
        return await collect_turns(session, since=WEEK_AGO, consent_version=consent)


async def test_reads_executive_chats_but_not_member_chats(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    staff = await _user(factory, "staff")
    member = await _user(factory, "member")
    await _turn(factory, staff, "회비가 3만원으로 바뀌었어요")
    await _turn(factory, member, "부원 혼자 한 질문")
    await _turn(factory, staff, "자료에 없는 질문", meta={"offer": "web"})

    turns = await _collect(factory)

    assert [(t.source_kind, t.question) for t in turns] == [
        ("staff_chat", "회비가 3만원으로 바뀌었어요"),
        ("no_evidence", "자료에 없는 질문"),
    ]


async def test_reads_any_thumbs_down_with_a_reason_only(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    member = await _user(factory, "member")
    with_reason = await _turn(factory, member, "보이차 온도?")
    no_reason = await _turn(factory, member, "녹차 온도?")
    thumbs_up = await _turn(factory, member, "홍차 온도?")
    await _rate(factory, member, with_reason, -1, "실제로는 100도예요")
    await _rate(factory, member, no_reason, -1, None)
    await _rate(factory, member, thumbs_up, 1, "좋아요")

    turns = await _collect(factory)

    assert [(t.source_kind, t.question, t.comment) for t in turns] == [
        ("feedback", "보이차 온도?", "실제로는 100도예요")
    ]


async def test_skips_deleted_failed_and_old_turns(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    staff = await _user(factory, "staff")
    await _turn(factory, staff, "지운 대화", chat_status="deleted")
    await _turn(factory, staff, "실패한 답", status="failed")
    await _turn(factory, staff, "오래된 질문", when=WEEK_AGO - timedelta(days=1))

    assert await _collect(factory) == []


async def test_consent_version_keeps_only_messages_after_agreeing(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    agreed = await _user(factory, "staff")
    not_agreed = await _user(factory, "staff")
    before = await _turn(
        factory, agreed, "동의 전 질문", when=datetime.now(UTC) - timedelta(days=2)
    )
    async with factory() as session:
        session.add(
            PrivacyConsent(
                user_id=agreed.id, version="v2", created_at=datetime.now(UTC) - timedelta(days=1)
            )
        )
        await session.commit()
    await _turn(factory, agreed, "동의 후 질문")
    await _turn(factory, not_agreed, "동의 안 한 사람 질문")

    turns = await _collect(factory, consent="v2")

    assert [t.question for t in turns] == ["동의 후 질문"]
    assert before.id not in {t.answer_id for t in turns}
