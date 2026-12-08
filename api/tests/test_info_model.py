"""info_versions table: numbering, defaults and the index-status check (ADR-035).

info_versions 테이블: 번호·기본값·색인 상태 검사 (ADR-035).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from api.app.db.base import Base
from api.app.db.models import InfoVersion


@pytest.fixture
async def factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


def test_table_is_registered() -> None:
    assert "info_versions" in Base.metadata.tables


async def test_a_new_version_waits_for_indexing(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    sections = [{"title": "회비", "body": "30,000원", "changed_on": "2026-12-09"}]
    async with factory() as session:
        row = InfoVersion(seq=1, sections=sections, created_at=datetime.now(UTC))
        session.add(row)
        await session.commit()
        await session.refresh(row)
    assert (row.index_status, row.indexed_at, row.restored_from) == ("pending", None, None)
    assert row.sections == sections


async def test_two_versions_cannot_share_a_number(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    async with factory() as session:
        session.add(InfoVersion(seq=1, sections=[], created_at=datetime.now(UTC)))
        await session.commit()
        session.add(InfoVersion(seq=1, sections=[], created_at=datetime.now(UTC)))
        with pytest.raises(IntegrityError):
            await session.commit()


async def test_index_status_is_one_of_three(factory: async_sessionmaker[AsyncSession]) -> None:
    async with factory() as session:
        session.add(
            InfoVersion(seq=1, sections=[], created_at=datetime.now(UTC), index_status="maybe")
        )
        with pytest.raises(IntegrityError):
            await session.commit()
