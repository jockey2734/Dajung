"""Shared in-memory SQLite for document-graph tests, with foreign keys enforced.

문서 그래프 테스트가 함께 쓰는 인메모리 SQLite (외래키 검사 켬).
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from api.app.db.base import Base


def _enforce_foreign_keys(engine: AsyncEngine) -> None:
    # SQLite ignores foreign keys unless asked; Postgres always enforces them, and an
    # edge written before its node passed here but failed there (2026-12-03).
    # SQLite는 요청하지 않으면 외래키를 무시한다. Postgres는 항상 검사하며, 노드보다
    # 먼저 쓴 엣지가 여기선 통과하고 거기선 실패했다 (2026-12-03).
    @event.listens_for(engine.sync_engine, "connect")
    def _on(dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


@pytest.fixture
async def factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine("sqlite+aiosqlite://")
    _enforce_foreign_keys(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()
