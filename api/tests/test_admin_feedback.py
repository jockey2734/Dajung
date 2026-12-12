"""Owner-only feedback viewer over synthetic in-memory data (2026-12-10).

합성 인메모리 데이터 기반 운영자 전용 피드백 보기 테스트 (2026-12-10).
"""

from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Feedback, Message, User
from api.tests.conftest import ApiHarness

URL = "/admin/feedback"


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


async def _rated_chat(
    factory: async_sessionmaker[AsyncSession],
    rater: User,
    turns: list[tuple[str, str, dict[str, Any]]],
    rating: int,
    comment: str | None = None,
    chat_status: str = "active",
) -> Message:
    """Seed one chat from (role, content, meta) turns and rate its last answer.

    (역할, 내용, meta) 턴으로 대화 하나를 만들고 마지막 답을 평가한다.
    """
    async with factory() as session:
        chat = ChatSession(
            user_id=rater.id, title="t", status=chat_status, message_count=len(turns), meta={}
        )
        session.add(chat)
        await session.flush()
        messages = [
            Message(
                session_id=chat.id,
                user_id=rater.id if role == "user" else None,
                role=role,
                content=content,
                sequence_no=i + 1,
                meta=meta,
            )
            for i, (role, content, meta) in enumerate(turns)
        ]
        session.add_all(messages)
        await session.flush()
        answer = messages[-1]
        session.add(
            Feedback(message_id=answer.id, user_id=rater.id, rating=rating, comment=comment)
        )
        await session.commit()
        return answer


async def test_owner_sees_question_answer_and_sources(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    meta = {
        "route": "knowledge_query",
        "backend": "local",
        "model_used": "qwen3.5:9b",
        "citations": [
            {"kind": "doc", "marker": 1, "source_file": "회비.md"},
            {"kind": "doc", "marker": 2, "source_file": "회비.md"},
            {"kind": "web", "marker": 3, "title": "웹 문서", "url": "https://example.org"},
        ],
    }
    await _rated_chat(
        factory,
        staff,
        [
            ("user", "첫 질문", {}),
            ("assistant", "첫 답", {}),
            ("user", "회비 얼마야?", {}),
            ("assistant", "학기당 2만원 [1]", meta),
        ],
        rating=-1,
        comment="[오래된 정보] 올해는 3만원",
    )

    response = await client.get(URL, headers=_headers(owner))

    assert response.status_code == 200
    body = response.json()
    assert (body["total"], body["thumbs_up"], body["thumbs_down"]) == (1, 0, 1)
    item = body["items"][0]
    assert item["question"] == "회비 얼마야?"
    assert item["answer"] == "학기당 2만원 [1]"
    assert item["comment"] == "[오래된 정보] 올해는 3만원"
    assert item["sources"] == ["회비.md", "웹 문서"]
    assert (item["route"], item["backend"], item["model"]) == (
        "knowledge_query",
        "local",
        "qwen3.5:9b",
    )
    assert item["rater"]["role"] == "staff"


async def test_rating_filter_and_newest_first(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    await _rated_chat(factory, staff, [("user", "q1", {}), ("assistant", "좋은 답", {})], 1)
    await _rated_chat(factory, staff, [("user", "q2", {}), ("assistant", "나쁜 답", {})], -1)

    everything = (await client.get(URL, headers=_headers(owner))).json()
    downs = (await client.get(URL, params={"rating": "down"}, headers=_headers(owner))).json()

    assert {i["answer"] for i in everything["items"]} == {"좋은 답", "나쁜 답"}
    assert [i["answer"] for i in downs["items"]] == ["나쁜 답"]
    assert (downs["total"], downs["thumbs_up"], downs["thumbs_down"]) == (1, 1, 1)


async def test_deleted_chats_are_left_out(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    await _rated_chat(
        factory, staff, [("user", "q", {}), ("assistant", "a", {})], -1, chat_status="deleted"
    )

    body = (await client.get(URL, headers=_headers(owner))).json()

    assert body["items"] == []
    assert body["thumbs_down"] == 0


# The privacy notice says only the operator reads other people's chats.
# 개인정보 안내: 다른 사람의 대화는 운영자만 본다.
@pytest.mark.parametrize("role", ["president", "staff", "member"])
async def test_only_the_owner_may_read_feedback(api_harness: ApiHarness, role: str) -> None:
    client, factory, _ = api_harness
    user = await _user(factory, role, f"{role}@test.local")

    response = await client.get(URL, headers=_headers(user))

    assert response.status_code == 403


async def test_feedback_viewer_needs_login(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness

    assert (await client.get(URL)).status_code == 401


async def test_unknown_rating_filter_is_rejected(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")

    response = await client.get(URL, params={"rating": "-1"}, headers=_headers(owner))

    assert response.status_code == 422


async def test_citations_keep_their_markers(api_harness: ApiHarness) -> None:
    """[n] in the answer can be matched to its file; old rows without kind are documents.

    답의 [n]을 파일과 짝지을 수 있다. kind가 없는 옛 행은 문서 인용이다.
    """
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    meta = {
        "citations": [
            {"marker": 1, "source_file": "회비.md", "locator": "2절", "category": "규칙"},
            {"kind": "web", "title": "웹 문서", "url": "https://example.org"},
            "malformed",
        ]
    }
    await _rated_chat(factory, staff, [("user", "q", {}), ("assistant", "답 [1]", meta)], -1)

    item = (await client.get(URL, headers=_headers(owner))).json()["items"][0]

    assert [(c["kind"], c["marker"], c["source_file"], c["title"]) for c in item["citations"]] == [
        ("doc", 1, "회비.md", None),
        ("web", None, None, "웹 문서"),
    ]
    assert item["citations"][0]["locator"] == "2절"


async def test_owner_marks_a_down_as_resolved_and_back(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    await _rated_chat(factory, staff, [("user", "q1", {}), ("assistant", "좋은 답", {})], 1)
    await _rated_chat(factory, staff, [("user", "q2", {}), ("assistant", "나쁜 답 1", {})], -1)
    await _rated_chat(factory, staff, [("user", "q3", {}), ("assistant", "나쁜 답 2", {})], -1)
    headers = _headers(owner)

    body = (await client.get(URL, headers=headers)).json()
    assert body["unresolved_down"] == 2
    target = next(i for i in body["items"] if i["answer"] == "나쁜 답 1")
    assert target["resolved_at"] is None

    done = await client.put(
        f"{URL}/{target['id']}/resolved", json={"resolved": True}, headers=headers
    )
    assert done.status_code == 200
    assert done.json()["resolved_at"] is not None

    open_only = (await client.get(URL, params={"unresolved": "true"}, headers=headers)).json()
    assert [i["answer"] for i in open_only["items"]] == ["나쁜 답 2"]
    assert (open_only["total"], open_only["unresolved_down"]) == (1, 1)
    assert (open_only["thumbs_up"], open_only["thumbs_down"]) == (1, 2)

    undone = await client.put(
        f"{URL}/{target['id']}/resolved", json={"resolved": False}, headers=headers
    )
    assert undone.json()["resolved_at"] is None
    assert (await client.get(URL, headers=headers)).json()["unresolved_down"] == 2


async def test_only_a_down_can_be_resolved(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner", "owner@test.local")
    staff = await _user(factory, "staff", "staff@test.local")
    await _rated_chat(factory, staff, [("user", "q", {}), ("assistant", "좋은 답", {})], 1)
    headers = _headers(owner)
    item = (await client.get(URL, headers=headers)).json()["items"][0]

    response = await client.put(
        f"{URL}/{item['id']}/resolved", json={"resolved": True}, headers=headers
    )
    missing = await client.put(
        f"{URL}/00000000-0000-0000-0000-000000000000/resolved",
        json={"resolved": True},
        headers=headers,
    )

    assert response.status_code == 422
    assert missing.status_code == 404


@pytest.mark.parametrize("role", ["president", "staff", "member"])
async def test_only_the_owner_may_resolve(api_harness: ApiHarness, role: str) -> None:
    client, factory, _ = api_harness
    user = await _user(factory, role, f"{role}@test.local")
    rated = await _rated_chat(factory, user, [("user", "q", {}), ("assistant", "a", {})], -1)
    async with factory() as session:
        feedback_id = (
            await session.execute(select(Feedback.id).where(Feedback.message_id == rated.id))
        ).scalar_one()

    response = await client.put(
        f"{URL}/{feedback_id}/resolved", json={"resolved": True}, headers=_headers(user)
    )

    assert response.status_code == 403
