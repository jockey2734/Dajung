"""Owner-only chat viewer (2026-12-10).

운영자 전용 대화 보기 (2026-12-10).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import Attachment, ChatSession, Feedback, Message, User
from api.tests.conftest import ApiHarness


async def _user(factory: async_sessionmaker[AsyncSession], role: str) -> User:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:6]}@example.com",
        password_hash=hash_password("pw12345678"),
        name=f"{role} 이름",
        role=role,
        status="active",
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def _chat(
    factory: async_sessionmaker[AsyncSession],
    owner: User,
    title: str,
    *,
    status: str = "active",
    last: datetime | None = None,
) -> ChatSession:
    chat = ChatSession(
        user_id=owner.id, title=title, status=status, message_count=2, last_message_at=last
    )
    async with factory() as session:
        session.add(chat)
        await session.commit()
        await session.refresh(chat)
    return chat


async def test_owner_lists_everyone_newest_first_and_filters(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner")
    member = await _user(factory, "member")
    staff = await _user(factory, "staff")
    now = datetime.now(UTC)
    await _chat(factory, member, "오래된", last=now - timedelta(days=2))
    await _chat(factory, staff, "최근", last=now)
    await _chat(factory, member, "지운 대화", status="deleted", last=now)

    everyone = (await client.get("/admin/chats", headers=_headers(owner))).json()
    one = (await client.get(f"/admin/chats?user_id={member.id}", headers=_headers(owner))).json()
    with_deleted = (
        await client.get("/admin/chats?include_deleted=true", headers=_headers(owner))
    ).json()

    assert [c["title"] for c in everyone["items"]] == ["최근", "오래된"]
    assert everyone["total"] == 2
    assert everyone["items"][1]["user"] == {
        "id": str(member.id),
        "name": "member 이름",
        "nickname": None,
        "role": "member",
    }
    assert [c["title"] for c in one["items"]] == ["오래된"]
    assert with_deleted["total"] == 3


async def test_owner_does_not_see_their_own_chats(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    owner = await _user(factory, "owner")
    member = await _user(factory, "member")
    await _chat(factory, owner, "내 대화")
    await _chat(factory, owner, "내가 지운 대화", status="deleted")
    await _chat(factory, member, "부원 대화")

    assert await _titles(api_harness, owner, "include_deleted=true") == ["부원 대화"]
    assert await _titles(api_harness, owner, "include_deleted=true&q=대화") == ["부원 대화"]
    assert await _titles(api_harness, owner, f"include_deleted=true&user_id={owner.id}") == []


async def test_owner_reads_one_chat_with_ratings_and_attachments(
    api_harness: ApiHarness,
) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner")
    staff = await _user(factory, "staff")
    chat = await _chat(factory, staff, "보이차")
    async with factory() as session:
        question = Message(
            session_id=chat.id, user_id=staff.id, role="user", content="보이차 온도?", sequence_no=1
        )
        hidden = Message(
            session_id=chat.id,
            user_id=staff.id,
            role="user",
            content="지운 질문",
            sequence_no=3,
            deleted_at=datetime.now(UTC),
        )
        answer = Message(
            session_id=chat.id,
            role="assistant",
            content="100도 [1]",
            sequence_no=2,
            meta={
                "route": "knowledge_query",
                "model_used": "qwen3.5:9b",
                "citations": [{"source_file": "보이차.md"}],
            },
        )
        session.add_all([question, hidden, answer])
        await session.flush()
        session.add(Feedback(message_id=answer.id, user_id=staff.id, rating=-1, comment="95도"))
        session.add(
            Attachment(
                user_id=staff.id,
                session_id=chat.id,
                message_id=question.id,
                original_filename="bag.png",
                mime_type="image/png",
                byte_size=1,
                sha256="0" * 64,
                storage_path="/tmp/x",
                parsed_text="",
                parsed_chars=0,
                parse_status="parsed",
            )
        )
        await session.commit()

    body = (await client.get(f"/admin/chats/{chat.id}", headers=_headers(owner))).json()

    assert body["chat"]["title"] == "보이차"
    assert [(m["role"], m["content"]) for m in body["messages"]] == [
        ("user", "보이차 온도?"),
        ("assistant", "100도 [1]"),
    ]
    assert body["messages"][0]["attachments"] == ["bag.png"]
    assert body["messages"][1]["sources"] == ["보이차.md"]
    assert body["messages"][1]["rating"] == -1
    assert body["messages"][1]["rating_comment"] == "95도"
    assert body["messages"][1]["citations"][0]["source_file"] == "보이차.md"
    assert body["messages"][1]["citations"][0]["kind"] == "doc"
    assert body["messages"][0]["citations"] == []


async def test_unknown_chat_is_404(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner")
    response = await client.get(f"/admin/chats/{uuid.uuid4()}", headers=_headers(owner))
    assert response.status_code == 404


@pytest.mark.parametrize("role", ["president", "staff", "member"])
async def test_only_the_owner_may_read_chats(api_harness: ApiHarness, role: str) -> None:
    client, factory, _ = api_harness
    viewer = await _user(factory, role)
    other = await _user(factory, "staff")
    chat = await _chat(factory, other, "남의 대화")

    listed = await client.get("/admin/chats", headers=_headers(viewer))
    opened = await client.get(f"/admin/chats/{chat.id}", headers=_headers(viewer))

    assert listed.status_code == 403
    assert opened.status_code == 403


async def _say(
    factory: async_sessionmaker[AsyncSession],
    chat: ChatSession,
    content: str,
    *,
    role: str = "user",
    meta: dict[str, str] | None = None,
    deleted: bool = False,
) -> None:
    async with factory() as session:
        session.add(
            Message(
                session_id=chat.id,
                user_id=chat.user_id if role == "user" else None,
                role=role,
                content=content,
                sequence_no=uuid.uuid4().int % 1_000_000,
                meta=meta or {},
                deleted_at=datetime.now(UTC) if deleted else None,
            )
        )
        await session.commit()


async def _titles(client: ApiHarness, owner: User, query: str) -> list[str]:
    http, _, _ = client
    response = await http.get(f"/admin/chats?{query}", headers=_headers(owner))
    assert response.status_code == 200
    return sorted(c["title"] for c in response.json()["items"])


async def test_search_finds_title_or_visible_message_text(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    owner = await _user(factory, "owner")
    member = await _user(factory, "member")
    await _chat(factory, member, "보이차 온도")
    body = await _chat(factory, member, "질문")
    await _say(factory, body, "Pu-erh 우리는 법")
    gone = await _chat(factory, member, "지운 메시지만")
    await _say(factory, gone, "보이차 몰래", deleted=True)
    percent = await _chat(factory, member, "할인")
    await _say(factory, percent, "회비 10% 할인")

    assert await _titles(api_harness, owner, "q=보이차") == ["보이차 온도"]
    assert await _titles(api_harness, owner, "q=pu-ERH") == ["질문"]
    assert await _titles(api_harness, owner, "q=10%25") == ["할인"]
    assert await _titles(api_harness, owner, "q=%25") == ["할인"]
    assert await _titles(api_harness, owner, "q=_") == []
    assert len(await _titles(api_harness, owner, "q=%20%20")) == 4


async def test_model_filter_splits_local_and_paid_answers(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    owner = await _user(factory, "owner")
    staff = await _user(factory, "staff")
    local = await _chat(factory, staff, "로컬")
    await _say(
        factory,
        local,
        "답",
        role="assistant",
        meta={"backend": "local", "model_used": "qwen3.5:9b"},
    )
    old = await _chat(factory, staff, "옛 로컬")
    await _say(factory, old, "답", role="assistant", meta={"model_used": "qwen3.5:9b"})
    paid = await _chat(factory, staff, "유료")
    await _say(
        factory, paid, "답", role="assistant", meta={"backend": "anthropic", "model_used": "x"}
    )
    legacy = await _chat(factory, staff, "옛 유료")
    await _say(factory, legacy, "답", role="assistant", meta={"model_used": "claude-haiku-5-5"})
    files = await _chat(factory, staff, "자료 목록")
    await _say(factory, files, "목록", role="assistant", meta={"model_used": "none"})
    await _chat(factory, staff, "답 없음")

    assert await _titles(api_harness, owner, "model=local") == ["로컬", "옛 로컬"]
    assert await _titles(api_harness, owner, "model=paid") == ["옛 유료", "유료"]
    assert len(await _titles(api_harness, owner, "")) == 6


async def test_filters_combine_and_bad_model_is_rejected(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner = await _user(factory, "owner")
    staff = await _user(factory, "staff")
    hit = await _chat(factory, staff, "보이차 유료")
    await _say(factory, hit, "답", role="assistant", meta={"backend": "anthropic"})
    miss = await _chat(factory, staff, "보이차 로컬")
    await _say(factory, miss, "답", role="assistant", meta={"model_used": "qwen3.5:9b"})

    assert await _titles(api_harness, owner, "q=보이차&model=paid") == ["보이차 유료"]
    bad = await client.get("/admin/chats?model=claude", headers=_headers(owner))
    assert bad.status_code == 422
