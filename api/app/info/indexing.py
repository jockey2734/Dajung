"""Re-index the current-info file after a save, one run at a time (ADR-035).

저장 뒤 현재 정보 파일을 다시 색인한다. 한 번에 하나씩 (ADR-035).

The run is the normal ingest pipeline for one file (local headers, old chunks
replaced, manifest, graph refresh). Each run reads the file as it is then, so
after quick saves the last run indexes the newest version.

실행은 파일 하나에 대한 보통 ingest 파이프라인이다(로컬 헤더, 옛 청크 교체,
매니페스트, 그래프 재생성). 실행마다 그때의 파일을 읽으므로 연속 저장 뒤에도 마지막
실행이 최신 판을 색인한다.
"""

from __future__ import annotations

import asyncio
import threading
import uuid
from datetime import UTC, datetime

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.logging import get_logger
from api.app.db.models import InfoVersion
from api.app.info.service import info_path
from api.app.ingest.pipeline import IngestReport, run_ingest_file

log = get_logger(__name__)

# A thread lock, not an asyncio one: runs happen in worker threads, and the CLI
# and the server use different event loops.
# asyncio 잠금이 아니라 스레드 잠금: 실행은 작업 스레드에서 돌고, CLI와 서버는
# 서로 다른 이벤트 루프를 쓴다.
_ingest_lock = threading.Lock()


def _ingest() -> IngestReport:
    with _ingest_lock:
        return run_ingest_file(info_path())


async def reindex_info(version_id: uuid.UUID, factory: async_sessionmaker[AsyncSession]) -> str:
    """Index the file and record "done" or "failed" on the version; never raises.

    파일을 색인하고 판에 "done"·"failed"를 남긴다. 예외를 내지 않는다.
    """
    try:
        report = await asyncio.to_thread(_ingest)
    except Exception as exc:  # noqa: BLE001 — background work must not crash
        log.error("info index failed", version_id=str(version_id), error=type(exc).__name__)
        status = "failed"
    else:
        status = "failed" if report.errors else "done"
        if report.errors:
            # Only the count: an error text can quote the file.
            # 개수만: 오류 글이 파일 내용을 인용할 수 있다.
            log.warning("info index failed", version_id=str(version_id), errors=len(report.errors))
    async with factory() as session:
        await session.execute(
            update(InfoVersion)
            .where(InfoVersion.id == version_id)
            .values(index_status=status, indexed_at=datetime.now(UTC))
        )
        await session.commit()
    if status == "done":
        log.info("info index done", version_id=str(version_id))
    return status


async def fail_unfinished_index(factory: async_sessionmaker[AsyncSession]) -> int:
    """Mark versions a stopped server left "pending" as failed; return the count.

    멈춘 서버가 "pending"으로 남긴 판을 실패로 표시하고 개수를 돌려준다.
    """
    async with factory() as session:
        result = await session.execute(
            update(InfoVersion)
            .where(InfoVersion.index_status == "pending")
            .values(index_status="failed")
        )
        await session.commit()
    return int(getattr(result, "rowcount", 0) or 0)
