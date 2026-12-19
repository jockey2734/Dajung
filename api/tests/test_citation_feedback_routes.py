"""Document-citation “안 맞아요” marks over synthetic in-memory data.

합성 인메모리 데이터 기반 문서 인용 “안 맞아요” 표시 테스트.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, CitationFeedback, Feedback, Message, User
from api.tests.conftest import ApiHarness

CITATIONS = [
    {
        "kind": "doc",
        "marker": 1,
        "source_file": "회비.md",
        "locator": "2절",
        "category": "규칙",
        "semester": "2026-1",
        "snippet": "학기당 2만원",
    },
    {
        # Old persisted rows have no kind; they are document citations.
        # 예전 저장 행에는 kind가 없다. 문서 인용이다.
        "marker": 2,
        "source_file": "회비.md",
        "locator": "3절",
        "category": "규칙",
        "snippet": "계좌 안내",
    },
    {"kind": "web", "marker": 3, "title": "웹 문서", "url": "https://example.org"},
]


@dataclass(frozen=True)
class SeededConversation:
    user: User
    headers: dict[str, str]
    chat: ChatSession
    user_message: Message
    assistant_message: Message


async def _seed_conversation(
    factory: async_sessionmaker[AsyncSession], email: str = "staff@test.local"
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
            user_id=user.id,
            title="근거 표시 테스트",
            status="active",
            message_count=2,
            meta={},
        )
        session.add(chat)
        await session.flush()

        user_message = Message(
            session_id=chat.id,
            user_id=user.id,
            role="user",
            content="질문",
            sequence_no=1,
            meta={},
        )
        assistant_message = Message(
            session_id=chat.id,
            user_id=None,
            role="assistant",
            content="답변 [1][2]",
            sequence_no=2,
            meta={"route": "knowledge_query", "citations": CITATIONS},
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


async def test_put_marks_a_citation_and_session_detail_returns_markers(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    seeded = await _seed_conversation(factory)
    base = f"/messages/{seeded.assistant_message.id}/citations"

    first = await client.put(f"{base}/2/feedback", headers=seeded.headers)
    second = await client.put(f"{base}/1/feedback", headers=seeded.headers)
    repeat = await client.put(f"{base}/2/feedback", headers=seeded.headers)

    assert first.status_code == 200
    assert first.json() == {"message_id": str(seeded.assistant_message.id), "marker": 2}
    assert second.status_code == 200
    assert repeat.status_code == 200

    detail = await client.get(f"/sessions/{seeded.chat.id}", headers=seeded.headers)
    assert detail.status_code == 200
    messages = detail.json()["messages"]
    assert messages[0]["citation_feedback_markers"] == []
    assert messages[1]["citation_feedback_markers"] == [1, 2]
    assert messages[1]["my_feedback"] is None

    async with factory() as session:
        count = (
            await session.execute(select(func.count()).select_from(CitationFeedback))
        ).scalar_one()
        feedback_count = (
            await session.execute(select(func.count()).select_from(Feedback))
        ).scalar_one()
    assert count == 2
    assert feedback_count == 0


async def test_delete_clears_only_the_chosen_marker(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    seeded = await _seed_conversation(factory)
    base = f"/messages/{seeded.assistant_message.id}/citations"
    await client.put(f"{base}/1/feedback", headers=seeded.headers)
    await client.put(f"{base}/2/feedback", headers=seeded.headers)

    response = await client.delete(f"{base}/1/feedback", headers=seeded.headers)

    assert response.status_code == 204
    detail = await client.get(f"/sessions/{seeded.chat.id}", headers=seeded.headers)
    assert detail.json()["messages"][1]["citation_feedback_markers"] == [2]
    assert (await client.delete(f"{base}/1/feedback", headers=seeded.headers)).status_code == 404


@pytest.mark.parametrize("marker", [3, 9])
async def test_rejects_markers_that_are_not_document_citations(
    api_harness: ApiHarness, marker: int
) -> None:
    client, factory, _ = api_harness
    seeded = await _seed_conversation(factory)
    url = f"/messages/{seeded.assistant_message.id}/citations/{marker}/feedback"

    put_response = await client.put(url, headers=seeded.headers)
    delete_response = await client.delete(url, headers=seeded.headers)

    assert put_response.status_code == 422
    assert put_response.json()["error"]["code"] == "citation_not_found"
    assert delete_response.status_code == 422


async def test_rejects_user_messages_foreign_messages_and_guests(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _seed_conversation(factory, "owner@test.local")
    other = await _seed_conversation(factory, "other@test.local")

    user_url = f"/messages/{owner.user_message.id}/citations/1/feedback"
    assert (await client.put(user_url, headers=owner.headers)).status_code == 422
    assert (await client.put(user_url, headers=owner.headers)).json()["error"][
        "code"
    ] == "feedback_not_allowed"

    foreign_url = f"/messages/{owner.assistant_message.id}/citations/1/feedback"
    assert (await client.put(foreign_url, headers=other.headers)).status_code == 404
    assert (await client.delete(foreign_url, headers=other.headers)).status_code == 404

    assert (await client.put(foreign_url)).status_code == 401
    assert (await client.delete(foreign_url)).status_code == 401
    assert (
        await client.put(f"/messages/{uuid.uuid4()}/citations/1/feedback", headers=owner.headers)
    ).status_code == 404
