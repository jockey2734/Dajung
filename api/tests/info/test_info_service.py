"""Current-info versions: validation, conflicts, change dates, file, restore (ADR-035).

현재 정보 판: 검증, 충돌, 바뀐 날짜, 파일, 되돌리기 (ADR-035).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from api.app.core.config import settings
from api.app.db.base import Base
from api.app.db.models import InfoVersion, User
from api.app.info import service
from api.app.info.service import (
    InfoConflictError,
    InfoInvalidError,
    InfoNotFoundError,
    SectionIn,
    clean_sections,
    info_path,
    restore_info,
    save_info,
)

# 2026-12-09 12:00 KST and the next day.
# 2026-12-09 12:00 KST와 다음 날.
_DAY1 = datetime(2026, 12, 9, 3, 0, tzinfo=UTC)
_DAY2 = _DAY1 + timedelta(days=1)


@pytest.fixture
async def factory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


async def _user(factory: async_sessionmaker[AsyncSession], name: str = "집행부원") -> User:
    user = User(
        email=f"{name}@example.com",
        password_hash="unused",  # pragma: allowlist secret
        name=name,
        role="staff",
        status="active",
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return user


def _two() -> list[SectionIn]:
    return [SectionIn("회비", "학기당 30,000원."), SectionIn("쓰는 플랫폼", "Teams")]


async def _count(factory: async_sessionmaker[AsyncSession]) -> int:
    async with factory() as session:
        return int((await session.execute(select(func.count(InfoVersion.id)))).scalar_one())


@pytest.mark.parametrize(
    ("sections", "message"),
    [
        ([SectionIn(f"s{i}", "") for i in range(21)], "20개"),
        ([SectionIn("   ", "x")], "제목을 적어"),
        ([SectionIn("가" * 41, "x")], "40자"),
        ([SectionIn("회비", "a"), SectionIn(" 회비 ", "b")], "두 번"),
        ([SectionIn("회비", "x" * 4001)], "4,000자"),
    ],
)
def test_invalid_sections_are_refused(sections: list[SectionIn], message: str) -> None:
    with pytest.raises(InfoInvalidError, match=message):
        clean_sections(sections)


def test_titles_collapse_spaces_and_bodies_are_trimmed() -> None:
    assert clean_sections([SectionIn("  쓰는\n플랫폼 ", "\r\nTeams\r\n")]) == [
        SectionIn("쓰는 플랫폼", "Teams")
    ]


async def test_first_save_writes_version_one_and_the_file(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    staff = await _user(factory)
    async with factory() as session:
        row = await save_info(
            session, actor=staff, base_version_id=None, sections=_two(), now=_DAY1
        )
    assert (row.seq, row.index_status, row.created_by) == (1, "pending", staff.id)
    assert row.sections == [
        {"title": "회비", "body": "학기당 30,000원.", "changed_on": "2026-12-09"},
        {"title": "쓰는 플랫폼", "body": "Teams", "changed_on": "2026-12-09"},
    ]
    text = info_path().read_text(encoding="utf-8")
    assert "semester: 2026-2" in text
    assert "## 회비\n(2026-12-09 수정)\n\n학기당 30,000원." in text
    assert "집행부원" not in text


async def test_a_stale_base_is_a_conflict_and_changes_nothing(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    staff = await _user(factory)
    async with factory() as session:
        first = await save_info(
            session, actor=staff, base_version_id=None, sections=_two(), now=_DAY1
        )
        await save_info(
            session, actor=staff, base_version_id=first.id, sections=_two()[:1], now=_DAY1
        )
    before = info_path().read_text(encoding="utf-8")
    async with factory() as session:
        with pytest.raises(InfoConflictError):
            await save_info(session, actor=staff, base_version_id=first.id, sections=_two())
    assert await _count(factory) == 2
    assert info_path().read_text(encoding="utf-8") == before


async def test_a_same_base_race_is_caught_by_the_unique_number(
    factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    # Both saves read version 1 as current; the database refuses the second seq 2.
    # 두 저장 모두 판 1을 현재로 읽었다. DB가 두 번째 seq 2를 거절한다.
    staff = await _user(factory)
    async with factory() as session:
        first = await save_info(
            session, actor=staff, base_version_id=None, sections=_two(), now=_DAY1
        )
        await save_info(session, actor=staff, base_version_id=first.id, sections=_two()[:1])

    async def stale(session: AsyncSession) -> InfoVersion:
        return first

    monkeypatch.setattr(service, "latest_version", stale)
    async with factory() as session:
        with pytest.raises(InfoConflictError):
            await save_info(session, actor=staff, base_version_id=first.id, sections=_two())
        # The session was rolled back, so it is usable again.
        # 세션이 롤백되어 다시 쓸 수 있다.
        await session.commit()
    assert await _count(factory) == 2


async def test_unchanged_sections_keep_their_change_date(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    staff = await _user(factory)
    async with factory() as session:
        first = await save_info(
            session, actor=staff, base_version_id=None, sections=_two(), now=_DAY1
        )
        second = await save_info(
            session,
            actor=staff,
            base_version_id=first.id,
            sections=[SectionIn("회비", "학기당 30,000원."), SectionIn("쓰는 플랫폼", "Notion")],
            now=_DAY2,
        )
    assert [s["changed_on"] for s in second.sections] == ["2026-12-09", "2026-12-10"]


async def test_a_failed_file_write_keeps_no_version(
    factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    staff = await _user(factory)

    def broken(sections: list[dict[str, Any]], now: datetime) -> Path:
        raise OSError("disk full")

    monkeypatch.setattr(service, "write_info_file", broken)
    async with factory() as session:
        with pytest.raises(OSError):
            await save_info(session, actor=staff, base_version_id=None, sections=_two())
        # A later commit on the same session must not keep the flushed version.
        # 같은 세션에서 나중에 커밋해도 flush된 판이 남으면 안 된다.
        await session.commit()
    assert await _count(factory) == 0


async def test_restore_copies_an_old_version_as_a_new_one(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    staff = await _user(factory)
    async with factory() as session:
        first = await save_info(
            session, actor=staff, base_version_id=None, sections=_two(), now=_DAY1
        )
        await save_info(
            session, actor=staff, base_version_id=first.id, sections=_two()[:1], now=_DAY1
        )
        restored = await restore_info(session, actor=staff, version_id=first.id)
    assert (restored.seq, restored.restored_from) == (3, first.id)
    assert [s["title"] for s in restored.sections] == ["회비", "쓰는 플랫폼"]
    assert "## 쓰는 플랫폼" in info_path().read_text(encoding="utf-8")


async def test_restoring_an_unknown_version_is_not_found(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    staff = await _user(factory)
    async with factory() as session:
        with pytest.raises(InfoNotFoundError):
            await restore_info(session, actor=staff, version_id=staff.id)


async def test_logs_never_carry_titles_or_bodies(
    factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    events: list[tuple[str, dict[str, Any]]] = []

    class _Recorder:
        def info(self, event: str, **fields: Any) -> None:
            events.append((event, fields))

        warning = error = info

    monkeypatch.setattr(service, "log", _Recorder())
    staff = await _user(factory)
    async with factory() as session:
        first = await save_info(
            session, actor=staff, base_version_id=None, sections=_two(), now=_DAY1
        )
        await restore_info(session, actor=staff, version_id=first.id)
    assert [event for event, _ in events] == ["info saved", "info restored"]
    assert not any(word in repr(events) for word in ("회비", "30,000", "Teams", "플랫폼"))
