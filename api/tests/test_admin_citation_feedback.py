"""Owner-only citation “안 맞아요” viewer over synthetic in-memory data.

합성 인메모리 데이터 기반 운영자 전용 근거 “안 맞아요” 보기 테스트.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, CitationFeedback, Message, User
from api.tests.conftest import ApiHarness

URL = "/admin/feedback/citations"

META: dict[str, Any] = {
    "route": "knowledge_query",
    "citations": [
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
            "marker": 2,
            "source_file": "회비.md",
            "locator": "3절",
            "category": "규칙",
            "snippet": "계좌 안내",
        },
        {
            "kind": "doc",
            "marker": 3,
            "source_file": "정기모임.md",
            "locator": "1절",
            "category": "운영",
            "snippet": "금요일 6시",
        },
        {"kind": "web", "title": "웹 문서", "url": "https://example.org"},
    ],
}


async def _user(factory: async_sessionmaker[AsyncSession], role: str, email: str) -> User:
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name=f"{role} 사용자",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def _marked_chat(
    factory: async_sessionmaker[AsyncSession],
    rater: User,
    marks: list[tuple[int, datetime]],
    chat_status: str = "active",
) -> Message:
    async with factory() as session:
        chat = ChatSession(
            user_id=rater.id, title="t", status=chat_status, message_count=2, meta={}
        )
        session.add(chat)
        await session.flush()
        question = Message(
            session_id=chat.id,
            user_id=rater.id,
            role="user",
            content="회비와 모임 시간 알려줘",
            sequence_no=1,
            meta={},
        )
        answer = Message(
            session_id=chat.id,
            user_id=None,
            role="assistant",
            content="학기당 2만원이고 금요일 6시입니다 [1][3]",
            sequence_no=2,
            meta=META,
        )
        session.add_all([question, answer])
        await session.flush()
        session.add_all(
            [
                CitationFeedback(
                    message_id=answer.id, user_id=rater.id, marker=marker, created_at=when
                )
                for marker, when in marks
            ]
        )
        await session.commit()
        return answer


async def test_owner_sees_marks_grouped_by_source_with_context(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    older = datetime(2026, 12, 19, 1, 0, tzinfo=UTC)
    newer = older + timedelta(minutes=5)
    await _marked_chat(factory, staff, [(1, older), (2, newer), (3, older)])

    response = await client.get(URL, headers=_headers(owner))

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert [(group["source_file"], group["count"]) for group in body["groups"]] == [
        ("회비.md", 2),
        ("정기모임.md", 1),
    ]
    group = body["groups"][0]
    assert [entry["marker"] for entry in group["entries"]] == [2, 1]
    entry = group["entries"][0]
    assert entry["source_file"] == "회비.md"
    assert entry["locator"] == "3절"
    assert entry["category"] == "규칙"
    assert entry["semester"] is None
    assert entry["snippet"] == "계좌 안내"
    assert entry["question"] == "회비와 모임 시간 알려줘"
    assert entry["answer"] == "학기당 2만원이고 금요일 6시입니다 [1][3]"
    assert entry["rater"]["role"] == "staff"
    assert entry["rater"]["name"] == "staff 사용자"
    assert entry["marker"] == 2


async def test_same_marker_from_two_users_counts_twice(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    member = await _user(factory, "member", "member@test.local")
    when = datetime(2026, 12, 19, 2, 0, tzinfo=UTC)
    await _marked_chat(factory, staff, [(1, when)])
    await _marked_chat(factory, member, [(1, when)])

    body = (await client.get(URL, headers=_headers(owner))).json()

    assert body["total"] == 2
    assert body["groups"][0]["count"] == 2
    assert {entry["rater"]["role"] for entry in body["groups"][0]["entries"]} == {
        "staff",
        "member",
    }


async def test_deleted_chats_are_left_out(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    await _marked_chat(
        factory, staff, [(1, datetime(2026, 12, 19, 3, 0, tzinfo=UTC))], chat_status="deleted"
    )

    body = (await client.get(URL, headers=_headers(owner))).json()

    assert body == {"groups": [], "total": 0}


async def test_missing_citation_falls_back_to_unknown_source(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    async with factory() as session:
        chat = ChatSession(user_id=staff.id, title="t", status="active", message_count=1, meta={})
        session.add(chat)
        await session.flush()
        answer = Message(
            session_id=chat.id,
            user_id=None,
            role="assistant",
            content="답",
            sequence_no=1,
            meta={"citations": []},
        )
        session.add(answer)
        await session.flush()
        session.add(
            CitationFeedback(
                message_id=answer.id,
                user_id=staff.id,
                marker=1,
                created_at=datetime(2026, 12, 19, 4, 0, tzinfo=UTC),
            )
        )
        await session.commit()

    body = (await client.get(URL, headers=_headers(owner))).json()

    assert body["total"] == 1
    assert body["groups"][0]["source_file"] == "알 수 없는 자료"
    assert body["groups"][0]["entries"][0]["question"] is None


@pytest.mark.parametrize("role", ["president", "staff", "member"])
async def test_only_the_owner_may_read_citation_feedback(
    api_harness: ApiHarness, role: str
) -> None:
    client, factory, _ = api_harness
    user = await _user(factory, role, f"{role}@test.local")

    assert (await client.get(URL, headers=_headers(user))).status_code == 403


async def test_citation_feedback_viewer_needs_login(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness

    assert (await client.get(URL)).status_code == 401
