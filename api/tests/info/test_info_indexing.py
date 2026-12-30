"""Current-info re-indexing and its status (ADR-035). The ingest run is faked.

현재 정보 재색인과 상태 (ADR-035). ingest 실행은 가짜.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from api.app.core.config import settings
from api.app.db.base import Base
from api.app.db.models import InfoVersion
from api.app.info import indexing
from api.app.info.service import info_path
from api.app.ingest.pipeline import IngestReport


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


async def _version(factory: async_sessionmaker[AsyncSession], seq: int = 1) -> InfoVersion:
    row = InfoVersion(seq=seq, sections=[], created_at=datetime.now(UTC))
    async with factory() as session:
        session.add(row)
        await session.commit()
    return row


async def _status(factory: async_sessionmaker[AsyncSession], row: InfoVersion) -> InfoVersion:
    async with factory() as session:
        fresh = await session.get(InfoVersion, row.id)
    assert fresh is not None
    return fresh


async def test_a_clean_run_marks_the_version_done(
    factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[Path] = []

    def fake(path: Path, dry_run: bool = False) -> IngestReport:
        seen.append(path)
        return IngestReport()

    monkeypatch.setattr(indexing, "run_ingest_file", fake)
    row = await _version(factory)
    assert await indexing.reindex_info(row.id, factory) == "done"
    assert seen == [info_path()]
    fresh = await _status(factory, row)
    assert fresh.index_status == "done" and fresh.indexed_at is not None


async def test_a_run_with_errors_marks_it_failed(
    factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    def fake(path: Path, dry_run: bool = False) -> IngestReport:
        report = IngestReport()
        report.errors.append(("현재_정보.md", "HeaderGenerationError: x"))
        return report

    monkeypatch.setattr(indexing, "run_ingest_file", fake)
    row = await _version(factory)
    assert await indexing.reindex_info(row.id, factory) == "failed"
    assert (await _status(factory, row)).index_status == "failed"


async def test_a_crashing_run_marks_it_failed(
    factory: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch
) -> None:
    def fake(path: Path, dry_run: bool = False) -> IngestReport:
        raise RuntimeError("local model down")

    monkeypatch.setattr(indexing, "run_ingest_file", fake)
    row = await _version(factory)
    assert await indexing.reindex_info(row.id, factory) == "failed"


async def test_startup_fails_versions_a_stopped_server_left_pending(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    left = await _version(factory, seq=1)
    assert await indexing.fail_unfinished_index(factory) == 1
    assert (await _status(factory, left)).index_status == "failed"
