"""Personal page API: nickname, memory switch, and memory view/edit/clear (plan I-1).

개인 페이지 API: 별명, 메모리 스위치, 메모리 보기·수정·비우기 (계획 I-1).
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User, UserMemory, UserMemoryHistory
from api.tests.conftest import ApiHarness


async def _seed(
    factory: async_sessionmaker[AsyncSession], email: str = "staff@example.com", role: str = "staff"
) -> tuple[User, dict[str, str]]:
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name="가상 실명",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    token = create_access_token(user.id, user.email, user.role)
    return user, {"Authorization": f"Bearer {token}"}


async def test_a_new_account_has_no_nickname_and_memory_on(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    me = (await client.get("/auth/me", headers=headers)).json()
    assert me["nickname"] is None
    assert me["memory_enabled"] is True
    assert me["can_edit_pantry"] is False


async def test_the_user_sets_and_clears_a_nickname(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    set_ = await client.patch("/me", headers=headers, json={"nickname": "  차덕후 "})
    assert set_.status_code == 200
    assert set_.json()["nickname"] == "차덕후"
    assert set_.json()["name"] == "가상 실명"
    cleared = await client.patch("/me", headers=headers, json={"nickname": "  "})
    assert cleared.json()["nickname"] is None


async def test_a_nickname_is_at_most_30_characters(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    response = await client.patch("/me", headers=headers, json={"nickname": "가" * 31})
    assert response.status_code == 422


async def test_the_user_cannot_change_their_real_name(api_harness: ApiHarness) -> None:
    # Owner decision 2026-12-06: the real name stays as signed up; the owner fixes typos.
    # 운하 결정 2026-12-06: 실명은 가입 때 값 그대로, 오타는 owner가 고친다.
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    response = await client.patch("/me", headers=headers, json={"name": "다른 이름"})
    assert response.status_code == 422
    assert (await client.get("/auth/me", headers=headers)).json()["name"] == "가상 실명"


async def test_the_memory_switch_is_saved(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    off = await client.patch("/me", headers=headers, json={"memory_enabled": False})
    assert off.json()["memory_enabled"] is False
    # Leaving the nickname out leaves it as it is.
    # 별명을 빼고 보내면 그대로 둔다.
    await client.patch("/me", headers=headers, json={"nickname": "차덕후"})
    assert (await client.get("/auth/me", headers=headers)).json()["memory_enabled"] is False


async def test_memory_is_empty_before_the_first_weekly_update(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    response = await client.get("/me/memory", headers=headers)
    assert response.status_code == 200
    assert response.json() == {"content": "", "updated_at": None, "enabled": True}


async def test_editing_memory_keeps_the_previous_text_once(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed(factory)
    async with factory() as session:
        session.add(UserMemory(user_id=user.id, content="- 옛 메모"))
        await session.commit()
    response = await client.put("/me/memory", headers=headers, json={"content": " - 새 메모 "})
    assert response.status_code == 200
    assert response.json()["content"] == "- 새 메모"
    assert response.json()["updated_at"] is not None
    async with factory() as session:
        history = (await session.execute(select(UserMemoryHistory.content))).scalars().all()
    assert history == ["- 옛 메모"]


async def test_memory_is_at_most_1000_characters(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    _, headers = await _seed(factory)
    response = await client.put("/me/memory", headers=headers, json={"content": "가" * 1001})
    assert response.status_code == 422


async def test_clearing_memory_removes_it_and_its_history(api_harness: ApiHarness) -> None:
    # Clearing is the user's privacy choice, so the kept generation goes too.
    # 비우기는 사용자의 개인정보 선택이라 보관본도 함께 지운다.
    client, factory, _ = api_harness
    user, headers = await _seed(factory)
    other, _ = await _seed(factory, email="other@example.com")
    async with factory() as session:
        session.add(UserMemory(user_id=user.id, content="- 지금 메모"))
        session.add(UserMemoryHistory(user_id=user.id, content="- 옛 메모"))
        session.add(UserMemory(user_id=other.id, content="- 남의 메모"))
        await session.commit()
    response = await client.delete("/me/memory", headers=headers)
    assert response.status_code == 204
    assert (await client.get("/me/memory", headers=headers)).json()["content"] == ""
    async with factory() as session:
        left = (await session.execute(select(UserMemory.user_id))).scalars().all()
        history = (await session.execute(select(UserMemoryHistory.user_id))).scalars().all()
    assert left == [other.id]
    assert history == []


async def test_the_personal_page_needs_a_login(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness
    assert (await client.patch("/me", json={"nickname": "x"})).status_code == 401
    assert (await client.get("/me/memory")).status_code == 401


async def test_the_personal_page_shows_the_job_title(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    user, headers = await _seed(factory)
    async with factory() as session:
        row = await session.get(User, user.id)
        assert row is not None
        row.title = "총무부장"
        await session.commit()
    assert (await client.get("/auth/me", headers=headers)).json()["title"] == "총무부장"
