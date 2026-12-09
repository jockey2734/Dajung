"""Re-index one note after a web write and log "done" or "failed" (ADR-036).

웹 쓰기 뒤 노트 하나를 다시 색인하고 "done"·"failed"를 남긴다 (ADR-036).
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from api.app.core.logging import get_logger
from api.app.ingest.pipeline import run_ingest_file
from api.app.notes.paths import notes_root
from api.app.notes.store import append_event, notes_lock

log = get_logger(__name__)


def reindex_note(path: Path, version_id: str) -> str:
    """Run in a worker thread (BackgroundTasks); never raises.

    작업 스레드(BackgroundTasks)에서 돈다. 예외를 내지 않는다.
    run_ingest_file takes the shared ingest lock (#144), so this waits for any
    running ingest; the note itself was already saved.
    run_ingest_file이 공용 인제스트 잠금(#144)을 잡아 돌고 있는 인제스트를 기다린다.
    노트 자체는 이미 저장됐다.
    """
    name = path.relative_to(notes_root()).as_posix()
    try:
        report = run_ingest_file(path)
        status = "failed" if report.errors else "done"
    except Exception as exc:  # noqa: BLE001 — background work must not crash
        log.error("note index failed", note=name, error=type(exc).__name__)
        status = "failed"
    with notes_lock():
        append_event(
            path,
            {
                "type": "indexed",
                "version": version_id,
                "status": status,
                "at": datetime.now(UTC).isoformat(),
            },
        )
    if status == "done":
        log.info("note index done", note=name, version=version_id)
    return status
