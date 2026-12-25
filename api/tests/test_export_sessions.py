"""Markdown export of my conversations over synthetic in-memory data.

합성 인메모리 데이터 기반 내 대화 Markdown 내보내기 테스트.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.tests.conftest import ApiHarness

URL = "/sessions/export"


@dataclass(frozen=True)
class SeededChat:
    chat: ChatSession
    messages: list[Message]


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
) -> SeededChat:
    meta = {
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
    async with factory() as session:
        chat = ChatSession(user_id=user.id, title=title, status=status, message_count=5, meta={})
        session.add(chat)
        await session.flush()
        rows = [
            Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="회비 얼마야?",
                sequence_no=1,
                status="completed",
                meta={},
            ),
            Message(
                session_id=chat.id,
                user_id=None,
                role="assistant",
                content="학기당 2만원입니다 [1]",
                sequence_no=2,
                status="completed",
                meta=meta,
            ),
            Message(
                session_id=chat.id,
                user_id=None,
                role="assistant",
                content="실패한 답",
                sequence_no=3,
                status="failed",
                meta=meta,
            ),
            Message(
                session_id=chat.id,
                user_id=None,
                role="assistant",
                content="작성 중인 답",
                sequence_no=4,
                status="streaming",
                meta=meta,
            ),
            Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="지운 질문",
                sequence_no=5,
                status="completed",
                meta={},
                deleted_at=datetime.now(UTC),
            ),
        ]
        session.add_all(rows)
        await session.commit()
        for row in rows:
            await session.refresh(row)
        return SeededChat(chat=chat, messages=rows)


async def test_single_export_has_text_markers_and_no_source_names(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    seeded = await _chat(factory, user, title="회비 이야기")

    response = await client.post(URL, headers=headers, json={"session_ids": [str(seeded.chat.id)]})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/markdown")
    disposition = response.headers["content-disposition"]
    assert re.fullmatch(r'attachment; filename="chat-\d{4}-\d{2}-\d{2}\.md"', disposition)
    text = response.text
    assert text.startswith("# 회비 이야기\n- 내보낸 날: ")
    assert "## 나\n\n회비 얼마야?" in text
    assert "## 다정 AI\n\n학기당 2만원입니다 [1]" in text
    assert "실패한 답" not in text
    assert "작성 중인 답" not in text
    assert "지운 질문" not in text
    assert "비밀자료.md" not in text
    assert "3절" not in text
    assert "https://example.org/secret" not in text


async def test_multiple_export_keeps_requested_order_and_uses_multi_filename(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    first = await _chat(factory, user, title="첫 대화")
    second = await _chat(factory, user, title="둘째 대화")

    response = await client.post(
        URL,
        headers=headers,
        json={"session_ids": [str(second.chat.id), str(first.chat.id), str(second.chat.id)]},
    )

    assert response.status_code == 200
    assert re.search(
        r'filename="dajung-chats-\d{4}-\d{2}-\d{2}\.md"', response.headers["content-disposition"]
    )
    text = response.text
    assert text.index("# 둘째 대화") < text.index("# 첫 대화")
    assert text.count("# 둘째 대화") == 1
    assert "\n\n---\n\n" in text


async def test_rejects_foreign_deleted_missing_and_mixed_ids(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner, owner_headers = await _user(factory, "owner@test.local")
    other, other_headers = await _user(factory, "other@test.local")
    mine = await _chat(factory, owner, title="내 대화")
    foreign = await _chat(factory, other, title="남의 대화")
    deleted = await _chat(factory, owner, title="지운 대화", status="deleted")

    foreign_response = await client.post(
        URL, headers=owner_headers, json={"session_ids": [str(foreign.chat.id)]}
    )
    mixed_response = await client.post(
        URL, headers=owner_headers, json={"session_ids": [str(mine.chat.id), str(foreign.chat.id)]}
    )
    deleted_response = await client.post(
        URL, headers=owner_headers, json={"session_ids": [str(deleted.chat.id)]}
    )
    missing_response = await client.post(
        URL, headers=owner_headers, json={"session_ids": [str(uuid.uuid4())]}
    )

    assert foreign_response.status_code == 404
    assert "남의 대화" not in foreign_response.text
    assert mixed_response.status_code == 404
    assert "내 대화" not in mixed_response.text
    assert deleted_response.status_code == 404
    assert missing_response.status_code == 404
    assert (
        await client.post(URL, headers=other_headers, json={"session_ids": [str(mine.chat.id)]})
    ).status_code == 404


async def test_requires_login_and_a_non_empty_valid_body(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    seeded = await _chat(factory, user)

    assert (await client.post(URL, json={"session_ids": [str(seeded.chat.id)]})).status_code == 401
    assert (await client.post(URL, headers=headers, json={"session_ids": []})).status_code == 422
    assert (
        await client.post(URL, headers=headers, json={"session_ids": ["nope"]})
    ).status_code == 422
    assert (
        await client.post(URL, headers=headers, json={"session_ids": [str(seeded.chat.id)] * 201})
    ).status_code == 422


async def test_export_uses_the_korean_date(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 23:30 UTC is already the next morning in Korea; UTC used to name it a day early.
    # UTC 23:30은 한국에선 이미 다음 날 아침이다. 예전엔 UTC라 하루 이른 날짜가 붙었다.
    from api.app.core.clock import KST
    from api.app.routes import sessions as sessions_mod

    morning = datetime(2026, 12, 25, 23, 30, tzinfo=UTC).astimezone(KST)
    monkeypatch.setattr(sessions_mod, "now_kst", lambda: morning)
    client, factory, _ = api_harness
    user, headers = await _user(factory, "staff@test.local")
    seeded = await _chat(factory, user, title="아침 대화")

    response = await client.post(URL, headers=headers, json={"session_ids": [str(seeded.chat.id)]})

    assert response.status_code == 200
    assert response.headers["content-disposition"] == 'attachment; filename="chat-2026-12-26.md"'
    assert response.text.startswith("# 아침 대화\n- 내보낸 날: 2026-12-26")
