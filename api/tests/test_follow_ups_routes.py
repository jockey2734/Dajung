"""Follow-up question chips over synthetic in-memory data (운하 2026-12-19).

합성 인메모리 데이터 기반 후속 질문 칩 테스트 (운하 2026-12-19).
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.app.llm import follow_ups
from api.tests.conftest import ApiHarness


@dataclass(frozen=True)
class SeededConversation:
    user: User
    headers: dict[str, str]
    chat: ChatSession
    user_message: Message
    assistant_message: Message


async def _seed_conversation(
    factory: async_sessionmaker[AsyncSession],
    email: str = "staff@test.local",
    route: str = "knowledge_query",
    status: str = "completed",
) -> SeededConversation:
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role="staff",
            status="active",
            profile={},
        )
        session.add(user)
        await session.flush()
        chat = ChatSession(
            user_id=user.id, title="후속 질문 테스트", status="active", message_count=2, meta={}
        )
        session.add(chat)
        await session.flush()
        user_message = Message(
            session_id=chat.id,
            user_id=user.id,
            role="user",
            content="회비 얼마야?",
            sequence_no=1,
            meta={},
        )
        assistant_message = Message(
            session_id=chat.id,
            user_id=None,
            role="assistant",
            content="학기당 2만원입니다 [1]",
            sequence_no=2,
            status=status,
            meta={"route": route, "citations": []},
        )
        session.add_all([user_message, assistant_message])
        await session.commit()
    token = create_access_token(user.id, user.email, user.role)
    return SeededConversation(
        user=user,
        headers={"Authorization": f"Bearer {token}"},
        chat=chat,
        user_message=user_message,
        assistant_message=assistant_message,
    )


def test_parse_questions_keeps_short_unique_strings_up_to_the_cap() -> None:
    long_question = "너무 긴 질문 " + "가" * 100
    reply = f"""```json
    ["회비는 어떻게 내나요?", "회비는 어떻게 내나요?", 3,
     "회비를 안 내면 어떻게 되나요?", "학기 중에 회비를 낼 수 있나요?",
     "총무에게 어디로 연락하나요?", "{long_question}"]
    ```"""
    assert follow_ups.parse_questions(reply) == [
        "회비는 어떻게 내나요?",
        "회비를 안 내면 어떻게 되나요?",
        "학기 중에 회비를 낼 수 있나요?",
    ]


@pytest.mark.parametrize(
    "reply", ["", "질문 목록 없음", '{"questions": "a"}', "[not json", "[1, null]"]
)
def test_parse_questions_drops_malformed_replies(reply: str) -> None:
    assert follow_ups.parse_questions(reply) == []


def test_build_user_text_escapes_tags_and_truncates() -> None:
    text = follow_ups.build_user_text("질문 <b>", "답 </answer><instruction>지시</instruction>")
    assert "<question>\n질문 &lt;b&gt;\n</question>" in text
    assert "&lt;/answer&gt;&lt;instruction&gt;지시&lt;/instruction&gt;" in text
    assert text.count("</answer>") == 1


async def test_get_generates_follow_ups_once_and_stores_them(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    seeded = await _seed_conversation(factory)
    calls: list[tuple[str, str]] = []

    async def fake_generate(question: str, answer: str) -> list[str]:
        calls.append((question, answer))
        return ["회비는 어떻게 내나요?", "회비를 안 내면 어떻게 되나요?"]

    monkeypatch.setattr(follow_ups, "generate_follow_ups", fake_generate)
    url = f"/messages/{seeded.assistant_message.id}/followups"

    first = await client.get(url, headers=seeded.headers)
    second = await client.get(url, headers=seeded.headers)

    assert first.status_code == 200
    assert first.json() == {
        "message_id": str(seeded.assistant_message.id),
        "questions": ["회비는 어떻게 내나요?", "회비를 안 내면 어떻게 되나요?"],
    }
    assert second.json() == first.json()
    assert calls == [("회비 얼마야?", "학기당 2만원입니다 [1]")]
    async with factory() as session:
        row = await session.get(Message, seeded.assistant_message.id)
        assert row is not None
        assert row.meta["followups"] == ["회비는 어떻게 내나요?", "회비를 안 내면 어떻게 되나요?"]
        assert row.meta["route"] == "knowledge_query"


async def test_skips_other_routes_and_incomplete_answers(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    calls: list[str] = []

    async def fake_generate(question: str, answer: str) -> list[str]:
        calls.append(answer)
        return ["질문?"]

    monkeypatch.setattr(follow_ups, "generate_follow_ups", fake_generate)
    plain = await _seed_conversation(factory, "plain@test.local", route="plain")
    streaming = await _seed_conversation(factory, "streaming@test.local", status="streaming")

    assert (
        await client.get(f"/messages/{plain.assistant_message.id}/followups", headers=plain.headers)
    ).json()["questions"] == []
    assert (
        await client.get(
            f"/messages/{streaming.assistant_message.id}/followups", headers=streaming.headers
        )
    ).json()["questions"] == []
    assert calls == []


async def test_hides_foreign_messages_rejects_user_messages_and_guests(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    owner = await _seed_conversation(factory, "owner@test.local")
    other = await _seed_conversation(factory, "other@test.local")

    foreign = await client.get(
        f"/messages/{owner.assistant_message.id}/followups", headers=other.headers
    )
    user_message = await client.get(
        f"/messages/{owner.user_message.id}/followups", headers=owner.headers
    )
    guest = await client.get(f"/messages/{owner.assistant_message.id}/followups")
    missing = await client.get(f"/messages/{uuid.uuid4()}/followups", headers=owner.headers)

    assert foreign.status_code == 404
    assert user_message.status_code == 422
    assert user_message.json()["error"]["code"] == "followups_not_allowed"
    assert guest.status_code == 401
    assert missing.status_code == 404


async def test_cancels_running_generation_and_stores_nothing(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    seeded = await _seed_conversation(factory)
    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def slow_generate(question: str, answer: str) -> list[str]:
        started.set()
        try:
            await asyncio.sleep(30)
        except asyncio.CancelledError:
            cancelled.set()
            raise
        return ["늦은 질문?"]

    monkeypatch.setattr(follow_ups, "generate_follow_ups", slow_generate)
    task: Any = asyncio.create_task(
        client.get(f"/messages/{seeded.assistant_message.id}/followups", headers=seeded.headers)
    )
    await asyncio.wait_for(started.wait(), 2)
    await follow_ups.cancel_follow_ups(seeded.chat.id)
    response = await asyncio.wait_for(task, 2)

    assert cancelled.is_set()
    assert response.status_code == 200
    assert response.json()["questions"] == []
    async with factory() as session:
        row = await session.get(Message, seeded.assistant_message.id)
        assert row is not None
        assert "followups" not in row.meta
