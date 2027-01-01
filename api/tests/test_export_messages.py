"""Markdown export of the messages picked in one conversation, over synthetic data.

대화 하나에서 고른 메시지의 Markdown 내보내기 테스트 (합성 인메모리 데이터).
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.app.schemas.chat import MAX_EXPORT_MESSAGES
from api.tests.conftest import ApiHarness

CITATIONS = {
    "route": "knowledge_query",
    "citations": [
        {
            "kind": "doc",
            "marker": 1,
            "source_file": "비밀자료.md",
            "locator": "3절",
            "snippet": "자료 내용",
        },
        {"kind": "web", "title": "웹 문서", "url": "https://example.org/secret"},
    ],
}


def _url(chat: ChatSession) -> str:
    return f"/sessions/{chat.id}/export"


def _ids(*messages: Message) -> dict[str, list[str]]:
    return {"message_ids": [str(message.id) for message in messages]}


async def _user(
    factory: async_sessionmaker[AsyncSession], email: str, role: str = "staff"
) -> tuple[User, dict[str, str]]:
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name="테스트",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        token = create_access_token(user.id, user.email, user.role)
        return user, {"Authorization": f"Bearer {token}"}


async def _chat(
    factory: async_sessionmaker[AsyncSession],
    user: User,
    title: str = "대화 제목",
    status: str = "active",
) -> tuple[ChatSession, dict[str, Message]]:
    """A conversation with two finished turns and one of each kind that must not leave.

    끝난 턴 둘과, 나가면 안 되는 종류를 하나씩 가진 대화.
    """
    async with factory() as session:
        chat = ChatSession(user_id=user.id, title=title, status=status, message_count=7, meta={})
        session.add(chat)
        await session.flush()

        def row(
            key: str, role: str, content: str, seq: int, status: str = "completed"
        ) -> tuple[str, Message]:
            mine = role == "user"
            return key, Message(
                session_id=chat.id,
                user_id=user.id if mine else None,
                role=role,
                content=content,
                sequence_no=seq,
                status=status,
                meta={} if mine else CITATIONS,
            )

        rows = dict(
            [
                row("q1", "user", "회비 얼마야?", 1),
                row("a1", "assistant", "학기당 2만원입니다 [1]", 2),
                row("q2", "user", "언제 내?", 3),
                row("a2", "assistant", "개강 첫 주에 냅니다 [1]", 4),
                row("failed", "assistant", "실패한 답", 5, "failed"),
                row("streaming", "assistant", "작성 중인 답", 6, "streaming"),
                row("deleted", "user", "지운 질문", 7),
            ]
        )
        rows["deleted"].deleted_at = datetime.now(UTC)
        session.add_all(rows.values())
        await session.commit()
        for message in rows.values():
            await session.refresh(message)
        return chat, rows


async def test_exports_only_the_picked_messages_without_source_names(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    chat, rows = await _chat(factory, user, title="회비 이야기")

    response = await client.post(_url(chat), headers=headers, json=_ids(rows["q1"], rows["a2"]))

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/markdown")
    disposition = response.headers["content-disposition"]
    assert re.fullmatch(r'attachment; filename="chat-\d{4}-\d{2}-\d{2}\.md"', disposition)
    text = response.text
    assert text.startswith("# 회비 이야기\n- 내보낸 날: ")
    assert "## 나\n\n회비 얼마야?" in text
    assert "## 다정 AI\n\n개강 첫 주에 냅니다 [1]" in text
    # Not picked, so not in the file.
    # 고르지 않았으니 파일에 없다.
    assert "학기당 2만원입니다" not in text
    assert "언제 내?" not in text
    assert "비밀자료.md" not in text
    assert "3절" not in text
    assert "https://example.org/secret" not in text


async def test_follows_the_conversation_order_whatever_the_request_order(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    chat, rows = await _chat(factory, user)

    response = await client.post(
        _url(chat), headers=headers, json=_ids(rows["a2"], rows["q1"], rows["a1"], rows["q1"])
    )

    assert response.status_code == 200
    text = response.text
    assert (
        text.index("회비 얼마야?") < text.index("학기당 2만원입니다") < text.index("개강 첫 주에")
    )
    assert text.count("회비 얼마야?") == 1


async def test_a_single_answer_can_be_picked_alone(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    chat, rows = await _chat(factory, user, title="한 줄")

    response = await client.post(_url(chat), headers=headers, json=_ids(rows["a1"]))

    assert response.status_code == 200
    assert "## 다정 AI\n\n학기당 2만원입니다 [1]" in response.text
    assert "## 나" not in response.text


async def test_normal_members_can_export_their_own_messages(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "member@test.local", role="member")
    chat, rows = await _chat(factory, user)

    response = await client.post(_url(chat), headers=headers, json=_ids(rows["q1"], rows["a1"]))

    assert response.status_code == 200


@pytest.mark.parametrize("key", ["failed", "streaming", "deleted"])
async def test_rejects_messages_that_are_not_finished_text(
    api_harness: ApiHarness, key: str
) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    chat, rows = await _chat(factory, user)

    alone = await client.post(_url(chat), headers=headers, json=_ids(rows[key]))
    mixed = await client.post(_url(chat), headers=headers, json=_ids(rows["q1"], rows[key]))

    assert alone.status_code == 404
    assert mixed.status_code == 404
    assert "회비 얼마야?" not in mixed.text


async def test_rejects_foreign_deleted_and_missing_conversations_and_messages(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    owner, owner_headers = await _user(factory, "owner@test.local")
    other, other_headers = await _user(factory, "other@test.local")
    mine, mine_rows = await _chat(factory, owner, title="내 대화")
    _, second_rows = await _chat(factory, owner, title="내 다른 대화")
    foreign, foreign_rows = await _chat(factory, other, title="남의 대화")
    deleted, deleted_rows = await _chat(factory, owner, title="지운 대화", status="deleted")

    # Someone else's conversation, with their own message ids.
    # 남의 대화와 그 대화의 메시지 id.
    foreign_chat = await client.post(
        _url(foreign), headers=owner_headers, json=_ids(foreign_rows["a1"])
    )
    # My conversation, but the message belongs to someone else's.
    # 대화는 내 것인데 메시지는 남의 대화 것.
    foreign_message = await client.post(
        _url(mine), headers=owner_headers, json=_ids(mine_rows["q1"], foreign_rows["a1"])
    )
    # Both are mine, but the message is from my other conversation.
    # 둘 다 내 것이지만 메시지가 내 다른 대화 것.
    crossed = await client.post(
        _url(mine), headers=owner_headers, json=_ids(mine_rows["q1"], second_rows["a1"])
    )
    deleted_chat = await client.post(
        _url(deleted), headers=owner_headers, json=_ids(deleted_rows["a1"])
    )
    missing_chat = await client.post(
        f"/sessions/{uuid.uuid4()}/export", headers=owner_headers, json=_ids(mine_rows["a1"])
    )
    missing_message = await client.post(
        _url(mine), headers=owner_headers, json={"message_ids": [str(uuid.uuid4())]}
    )
    by_other = await client.post(_url(mine), headers=other_headers, json=_ids(mine_rows["a1"]))

    for response in (
        foreign_chat,
        foreign_message,
        crossed,
        deleted_chat,
        missing_chat,
        missing_message,
        by_other,
    ):
        assert response.status_code == 404
        assert "학기당 2만원입니다" not in response.text


async def test_requires_login_and_a_valid_body(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    chat, rows = await _chat(factory, user)
    one = str(rows["a1"].id)

    assert (await client.post(_url(chat), json={"message_ids": [one]})).status_code == 401
    assert (
        await client.post(_url(chat), headers=headers, json={"message_ids": []})
    ).status_code == 422
    assert (
        await client.post(_url(chat), headers=headers, json={"message_ids": ["nope"]})
    ).status_code == 422
    too_many = [one] * (MAX_EXPORT_MESSAGES + 1)
    assert (
        await client.post(_url(chat), headers=headers, json={"message_ids": too_many})
    ).status_code == 422
    # Word and PDF are not built yet, so only Markdown is accepted.
    # Word와 PDF는 아직 만들지 않아 Markdown만 받는다.
    assert (
        await client.post(
            _url(chat), headers=headers, json={"message_ids": [one], "format": "docx"}
        )
    ).status_code == 422
    assert (
        await client.post(_url(chat), headers=headers, json={"message_ids": [one], "format": "md"})
    ).status_code == 200


async def test_export_uses_the_korean_date(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 23:30 UTC is already the next morning in Korea.
    # UTC 23:30은 한국에선 이미 다음 날 아침이다.
    from api.app.core.clock import KST
    from api.app.routes import sessions as sessions_mod

    morning = datetime(2026, 12, 25, 23, 30, tzinfo=UTC).astimezone(KST)
    monkeypatch.setattr(sessions_mod, "now_kst", lambda: morning)
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    chat, rows = await _chat(factory, user, title="아침 대화")

    response = await client.post(_url(chat), headers=headers, json=_ids(rows["a1"]))

    assert response.status_code == 200
    assert response.headers["content-disposition"] == 'attachment; filename="chat-2026-12-26.md"'
    assert response.text.startswith("# 아침 대화\n- 내보낸 날: 2026-12-26")
