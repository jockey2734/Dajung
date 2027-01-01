"""Confirmed minutes: the Word and PDF files and the copy search reads (ADR-048).

확정한 회의록: Word·PDF 파일과 검색이 읽는 사본 (ADR-048).

Confirming writes `final.docx`, `final.pdf` and `search/<title>.md` into the meeting's
folder. Everything else in the archive is closed to ingest (ingest/exclude.py); the
search folder is the one opening, so `dajung ingest` also finds the copies again after a
full rebuild.
확정하면 회의 폴더에 `final.docx`, `final.pdf`, `search/<제목>.md`를 쓴다. 아카이브의
나머지는 인제스트에 닫혀 있고(ingest/exclude.py) search 폴더만 열려 있다. 그래서 전체를
다시 색인해도 `dajung ingest`가 사본을 다시 찾는다.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from api.app.core.logging import get_logger
from api.app.created_files import download_name
from api.app.db.models import MeetingMinutes
from api.app.export_docx import build_document_docx
from api.app.export_pdf import build_document_pdf
from api.app.ingest.metadata import final_minutes_id
from api.app.ingest.pipeline import forget_files, load_manifest, run_ingest_file
from api.app.minutes import store

log = get_logger(__name__)

FORMATS = ("docx", "pdf")

_MARKS = re.compile(r"([\\`*_\[\]<>#|~&])")
_LIST_START = re.compile(r"^(\d+)([.)])(?=\s)|^([-+])(?=\s)")


def _literal(text: str) -> str:
    """Typed text as Markdown that shows exactly what was typed.

    적은 글이 그대로 보이는 Markdown.
    """
    escaped = _MARKS.sub(r"\\\1", text)
    return _LIST_START.sub(lambda m: f"{m[1]}\\{m[2]}" if m[1] else f"\\{m[3]}", escaped)


def _search_dir(semester: str, minutes_id: str) -> Path:
    return store.folder(semester, minutes_id) / "search"


def write_files(meta: store.Meta, body: store.Body, made_on: str) -> None:
    """Build both files first, then write; a failed build leaves the last ones alone.

    두 파일을 먼저 다 만든 뒤 쓴다. 만들기에 실패하면 지난 파일은 그대로다.
    """
    store.require_archive()
    title = str(meta["title"])
    document = store.render_sections(meta, body, literal=_literal, boxes=("☐", "☑"))
    built = {
        "docx": build_document_docx(title, made_on, document, []),
        "pdf": build_document_pdf(title, made_on, document, []),
    }
    semester, minutes_id = str(meta["semester"]), str(meta["id"])
    target = store.folder(semester, minutes_id)
    for file_format, data in built.items():
        fresh = target / f"final.{file_format}.tmp"
        fresh.write_bytes(data)
        fresh.replace(target / f"final.{file_format}")
    search = _search_dir(semester, minutes_id)
    search.mkdir(exist_ok=True)
    store.write_text(
        search / search_name(title),
        f"---\ndoc_type: minutes\nsemester: '{semester}'\n---\n"
        f"# {title} 회의록\n\n{store.render_sections(meta, body)}",
    )


def search_name(title: str) -> str:
    # The name is what chat shows as the source, so it carries the title.
    # 채팅이 출처로 보여 주는 이름이라 제목을 담는다.
    return download_name(title, "md")


def file_path(semester: str, minutes_id: str, file_format: str) -> Path | None:
    path = store.folder(semester, minutes_id) / f"final.{file_format}"
    return path if path.is_file() else None


def word_behind(copy: Path) -> Path | None:
    """The Word file people get in place of a search copy; None for any other path.

    검색용 사본 대신 사람이 받는 Word 파일. 다른 경로면 None.
    """
    if final_minutes_id(copy) is None:
        return None
    path = copy.resolve().parent.parent / "final.docx"
    return path if path.is_file() else None


def _copies(semester: str, minutes_id: str) -> set[Path]:
    """Every search copy of this meeting: on disk, or still known to the index.

    이 회의의 검색용 사본 전부: 디스크에 있거나 색인이 아직 아는 것.
    """
    search = _search_dir(semester, minutes_id)
    known = {Path(key) for key in load_manifest() if Path(key).parent == search}
    return known | set(search.glob("*.md"))


def drop_from_search(semester: str, minutes_id: str, keep: Path | None = None) -> None:
    """Take the meeting's copies out of search and off the disk, except `keep`.

    회의의 사본을 검색과 디스크에서 뺀다. `keep`은 남긴다.
    """
    old = sorted(_copies(semester, minutes_id) - ({keep} if keep else set()))
    if old:
        forget_files(old)
        for path in old:
            path.unlink(missing_ok=True)


def _index(semester: str, minutes_id: str) -> bool:
    # Read now, not when asked: after two quick confirmations both runs index the newest.
    # 부탁받은 때가 아니라 지금 읽는다: 확정을 연달아 누르면 두 번 다 최신을 색인한다.
    meta, _ = store.read(semester, minutes_id)
    if meta.get("deleted_at"):
        return False
    copy = _search_dir(semester, minutes_id) / search_name(str(meta["final_title"]))
    report = run_ingest_file(copy)
    if report.errors or not copy.is_file() or str(copy) not in load_manifest():
        return False
    drop_from_search(semester, minutes_id, keep=copy)
    return True


async def index_final(
    semester: str,
    minutes_id: uuid.UUID,
    finalized_at: datetime,
    factory: async_sessionmaker[AsyncSession],
) -> None:
    """Put the confirmed copy into search and record how it went; never raises.

    확정한 사본을 검색에 넣고 결과를 남긴다. 예외를 내지 않는다.
    """
    try:
        done = await run_in_threadpool(_index, semester, minutes_id.hex)
    except Exception as exc:  # noqa: BLE001 — background work must not crash
        log.error("minutes index failed", minutes_id=str(minutes_id), error=type(exc).__name__)
        done = False
    async with factory() as session:
        # Only while this confirmation is the newest; a later one reports for itself.
        # 이 확정이 아직 최신일 때만. 뒤의 확정은 스스로 결과를 남긴다.
        await session.execute(
            update(MeetingMinutes)
            .where(
                MeetingMinutes.id == minutes_id,
                MeetingMinutes.finalized_at == finalized_at.astimezone(UTC),
            )
            .values(index_status="done" if done else "failed")
        )
        await session.commit()
    log.info("minutes index finished", minutes_id=str(minutes_id), done=done)


async def fail_unfinished_minutes_index(factory: async_sessionmaker[AsyncSession]) -> int:
    """Mark what a stopped server left "pending" as failed; return the count.

    멈춘 서버가 "pending"으로 남긴 것을 실패로 표시하고 개수를 돌려준다.
    """
    async with factory() as session:
        result = await session.execute(
            update(MeetingMinutes)
            .where(MeetingMinutes.index_status == "pending")
            .values(index_status="failed")
        )
        await session.commit()
    rowcount: Any = getattr(result, "rowcount", 0)
    return int(rowcount or 0)
