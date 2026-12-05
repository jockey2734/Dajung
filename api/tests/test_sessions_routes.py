"""Session history routes over in-memory SQLite.

인메모리 SQLite 위의 세션 이력 라우트 테스트.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, User
from api.tests.conftest import ApiHarness


async def _seed_user(
    factory: async_sessionmaker[AsyncSession],
    email: str = "staff@test.local",
    role: str = "staff",
) -> tuple[User, dict[str, str]]:
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    token = create_access_token(user.id, user.email, user.role)
    return user, {"Authorization": f"Bearer {token}"}


async def _seed_session(
    factory: async_sessionmaker[AsyncSession],
    user: User,
    title: str,
    n_messages: int = 2,
    minutes_ago: int = 0,
) -> ChatSession:
    when = datetime.now(UTC) - timedelta(minutes=minutes_ago)
    async with factory() as session:
        chat = ChatSession(
            user_id=user.id,
            title=title,
            status="active",
            message_count=n_messages,
            last_message_at=when,
            meta={},
        )
        session.add(chat)
        await session.flush()
        for i in range(n_messages):
            session.add(
                Message(
                    session_id=chat.id,
                    user_id=user.id if i % 2 == 0 else None,
                    role="user" if i % 2 == 0 else "assistant",
                    content=f"메시지 {i}",
                    sequence_no=i + 1,
                    meta={"route": "knowledge_query"} if i % 2 else {},
                )
            )
        await session.commit()
        await session.refresh(chat)
    return chat


async def test_list_orders_by_recent(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    await _seed_session(factory, user, "오래된 대화", minutes_ago=60)
    await _seed_session(factory, user, "최신 대화", minutes_ago=1)

    resp = await client.get("/sessions", headers=headers)
    assert resp.status_code == 200
    titles = [s["title"] for s in resp.json()["sessions"]]
    assert titles == ["최신 대화", "오래된 대화"]


# The list carries today's remaining questions so the composer is right on page load,
# not only after the first answer.
# 목록이 오늘 남은 질문 수를 함께 줘서, 입력창이 첫 답변 뒤가 아니라 처음부터 맞다.
async def test_list_reports_todays_remaining_questions(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(settings, "daily_chat_limit", 5)
    user, headers = await _seed_user(factory)
    await _seed_session(factory, user, "오늘 대화", n_messages=4)

    resp = await client.get("/sessions", headers=headers)
    assert resp.json()["remaining"] == 3


async def test_list_reports_no_cap_for_the_owner(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory, email="owner@test.local", role="owner")

    resp = await client.get("/sessions", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["remaining"] is None


async def test_detail_returns_messages_in_order(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    chat = await _seed_session(factory, user, "상세", n_messages=3)

    resp = await client.get(f"/sessions/{chat.id}", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert [m["content"] for m in body["messages"]] == ["메시지 0", "메시지 1", "메시지 2"]
    assert body["messages"][1]["metadata"]["route"] == "knowledge_query"


async def test_foreign_session_404_not_403(api_harness: ApiHarness) -> None:
    # Existence must not be revealed (serving-plan §9, 2026-07-08).
    # 존재를 노출하면 안 된다 (serving-plan §9, 2026-07-08).
    client, factory, _ = api_harness
    owner_user, _ = await _seed_user(factory, "a@test.local")
    _, other_headers = await _seed_user(factory, "b@test.local")
    chat = await _seed_session(factory, owner_user, "남의 대화")

    resp = await client.get(f"/sessions/{chat.id}", headers=other_headers)
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "not_found"


async def test_missing_session_404(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed_user(factory)
    resp = await client.get(f"/sessions/{uuid.uuid4()}", headers=headers)
    assert resp.status_code == 404


async def test_soft_delete_hides_from_list(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    chat = await _seed_session(factory, user, "지울 대화")

    resp = await client.delete(f"/sessions/{chat.id}", headers=headers)
    assert resp.status_code == 204
    resp = await client.get("/sessions", headers=headers)
    assert resp.json()["sessions"] == []
    # Detail of a deleted session behaves like a missing one.
    # 삭제된 세션 상세는 없는 세션과 동일하게 동작한다.
    resp = await client.get(f"/sessions/{chat.id}", headers=headers)
    assert resp.status_code == 404


async def test_requires_auth(api_harness: ApiHarness) -> None:
    client, *_ = api_harness
    assert (await client.get("/sessions")).status_code == 401


async def _add_answer_in_progress(
    factory: async_sessionmaker[AsyncSession], chat: ChatSession, minutes_ago: int = 0
) -> None:
    async with factory() as session:
        session.add(
            Message(
                session_id=chat.id,
                user_id=None,
                role="assistant",
                content="",
                sequence_no=chat.message_count + 1,
                status="streaming",
                meta={"route": "auto", "stage": "retrieving"},
                created_at=datetime.now(UTC) - timedelta(minutes=minutes_ago),
            )
        )
        await session.commit()


async def test_list_marks_sessions_still_answering(api_harness: ApiHarness) -> None:
    # The sidebar shows which chats are still being answered.
    # 사이드바가 아직 답하는 중인 대화를 표시한다.
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    busy = await _seed_session(factory, user, "답변 중", n_messages=1)
    await _add_answer_in_progress(factory, busy)
    stuck = await _seed_session(factory, user, "멈춘 답", n_messages=1)
    await _add_answer_in_progress(factory, stuck, minutes_ago=120)
    await _seed_session(factory, user, "끝난 대화")

    body = (await client.get("/sessions", headers=headers)).json()
    answering = {item["title"]: item["answering"] for item in body["sessions"]}
    assert answering == {"답변 중": True, "멈춘 답": False, "끝난 대화": False}


async def test_detail_reports_each_message_status(api_harness: ApiHarness) -> None:
    # A reloaded page needs the status to show the progress, not an empty bubble.
    # 다시 불러온 화면은 빈 말풍선이 아니라 진행 상태를 보여 주려면 status가 필요하다.
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    busy = await _seed_session(factory, user, "답변 중", n_messages=1)
    await _add_answer_in_progress(factory, busy)
    stuck = await _seed_session(factory, user, "멈춘 답", n_messages=1)
    await _add_answer_in_progress(factory, stuck, minutes_ago=120)

    busy_body = (await client.get(f"/sessions/{busy.id}", headers=headers)).json()
    assert [m["status"] for m in busy_body["messages"]] == ["completed", "streaming"]
    assert busy_body["messages"][1]["metadata"]["stage"] == "retrieving"
    # Past the stale limit the answer will never finish: report it failed.
    # 오래된 한도를 넘긴 답은 끝나지 않는다: 실패로 알린다.
    stuck_body = (await client.get(f"/sessions/{stuck.id}", headers=headers)).json()
    assert [m["status"] for m in stuck_body["messages"]] == ["completed", "failed"]


# 운하, 2026-12-05: sessions can be renamed from the sidebar.
# 운하 2026-12-05: 사이드바에서 대화 이름을 바꿀 수 있다.
async def test_rename_sets_a_trimmed_title(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    chat = await _seed_session(factory, user, "자동 제목")

    resp = await client.patch(
        f"/sessions/{chat.id}", json={"title": "  회비 정리  "}, headers=headers
    )
    assert resp.status_code == 200
    assert resp.json() == {"id": str(chat.id), "title": "회비 정리"}
    listed = (await client.get("/sessions", headers=headers)).json()["sessions"]
    assert [s["title"] for s in listed] == ["회비 정리"]
    async with factory() as session:
        saved = await session.get(ChatSession, chat.id)
        assert saved is not None and saved.meta.get("title_by") == "user"


async def test_rename_rejects_blank_and_too_long_titles(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed_user(factory)
    chat = await _seed_session(factory, user, "자동 제목")
    for bad in ("", "   ", "가" * 101):
        resp = await client.patch(f"/sessions/{chat.id}", json={"title": bad}, headers=headers)
        assert resp.status_code == 422, bad
    resp = await client.get(f"/sessions/{chat.id}", headers=headers)
    assert resp.json()["title"] == "자동 제목"


async def test_rename_of_foreign_or_deleted_session_is_404(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    owner_user, owner_headers = await _seed_user(factory, "a@test.local")
    _, other_headers = await _seed_user(factory, "b@test.local")
    chat = await _seed_session(factory, owner_user, "남의 대화")

    resp = await client.patch(f"/sessions/{chat.id}", json={"title": "x"}, headers=other_headers)
    assert resp.status_code == 404
    await client.delete(f"/sessions/{chat.id}", headers=owner_headers)
    resp = await client.patch(f"/sessions/{chat.id}", json={"title": "x"}, headers=owner_headers)
    assert resp.status_code == 404
