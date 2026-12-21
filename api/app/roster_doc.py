"""Generated staff roster note for answers (운하 2026-12-21, ADR-041).

운영진 명단이 답에 쓰이는 문서 (운하 2026-12-21, ADR-041).

`staff_semesters`는 관리자 명단 화면이 쓰는 표다. 이 모듈이 그 표 전체를 평범한
정리 자료 파일(data/knowledge/handover/운영진_명단.md)로 만들어, 답변 검색이 질문 모양과
상관없이 그 문서를 찾게 한다. 명단을 저장할 때마다 다시 쓰고 색인한다.

The admin roster table (`staff_semesters`) is turned into one ordinary curated note under
data/knowledge/handover/ so normal retrieval finds it for any wording of the question.
Each save rewrites the file and re-indexes it in the background.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.logging import get_logger
from api.app.db.models import StaffSemester
from api.app.ingest.metadata import ROSTER_DOC_FILENAME, curated_dir
from api.app.roster import list_roster, semester_key

log = get_logger(__name__)

ROSTER_TITLE = "다정 운영진 명단"
GENERATED_NOTICE = (
    "이 파일은 등록된 운영진 명단 내용을 그대로 옮긴다. 직접 고치지 않는다. "
    "등록된 행을 그대로 답의 기준으로 쓴다."
)
# Repeated in every semester section so each chunk carries it, not only the top chunk.
# 학기 절마다 한 번 더 적어 첫 청크가 아닌 청크에도 권위 문장이 실리게 한다.
SECTION_AUTHORITY = (
    "이 학기 명단은 등록된 운영진 명단 그대로다. "
    "부서·직책·이름은 이 표를 기준으로 하고, 다른 자료와 다르면 이 표를 따른다."
)
# Table order follows the club's reading order: 회장단, 기획부, 운영지원부, 홍보부, 총무부.
# 표 순서는 동아리에서 읽는 순서를 따른다: 회장단, 기획부, 운영지원부, 홍보부, 총무부.
DEPARTMENT_ORDER = ("회장단", "기획부", "운영지원부", "홍보부", "총무부")
POSITION_ORDER = ("회장", "부회장", "부장", "차장")
_DEPARTMENT_RANK = {name: rank for rank, name in enumerate(DEPARTMENT_ORDER)}
_POSITION_RANK = {name: rank for rank, name in enumerate(POSITION_ORDER)}


def _department_rank(department: str) -> int:
    return _DEPARTMENT_RANK.get(department, len(DEPARTMENT_ORDER))


def _position_rank(position: str | None) -> int:
    return _POSITION_RANK.get(position or "", len(POSITION_ORDER))


# One refresh at a time in this process, so rapid saves end on the newest file.
# 이 프로세스에서 새로고침은 한 번에 하나. 빠르게 저장해도 마지막이 최신 파일을 남긴다.
_REFRESH_LOCK = asyncio.Lock()


@dataclass(frozen=True)
class RosterDocSync:
    """What one refresh did: path (None if no rows), ingest report, success flag.

    새로고침 한 번의 결과: 경로(0행이면 None), 인제스트 보고서, 성공 여부.
    """

    path: Path | None
    report: object | None
    ok: bool


def roster_doc_path() -> Path:
    return curated_dir() / "handover" / ROSTER_DOC_FILENAME


def _term_name(term: int) -> str:
    return "1학기" if term == 1 else "2학기"


def semester_title(semester: str) -> str:
    """Section heading with the year, term, code, and searchable officer words.

    연도·학기·코드와 검색에 잡히는 운영진 낱말을 넣은 절 제목.
    """
    year, term = semester_key(semester)
    return f"## {year}년 {_term_name(term)} ({semester}) 운영진·집행부·임원 명단"


def _cell(value: str) -> str:
    return " ".join(value.replace("|", "\\|").split()) or "—"


def _row_cell(value: str | None) -> str:
    return _cell(value) if value else "—"


def render_roster_doc(rows: Sequence[StaffSemester]) -> str:
    """Render every roster row as one curated Markdown note; newest semester first.

    모든 명단 행을 정리 노트 하나로 만든다. 새 학기가 위에 온다.
    """
    ordered = sorted(
        rows,
        key=lambda row: (
            -semester_key(row.semester)[0],
            -semester_key(row.semester)[1],
            _department_rank(row.department),
            row.department,
            _position_rank(row.position),
            row.position or "",
            row.member_name,
        ),
    )
    lines = [
        "---",
        f"# {GENERATED_NOTICE}",
        "doc_type: staff_roster",
        "role: general",
        "curated: true",
        "topic: staff_roster",
        "sensitivity: low",
        "requires_hitl: false",
        "---",
        "",
        f"# {ROSTER_TITLE}",
        "",
        GENERATED_NOTICE,
    ]
    current: str | None = None
    for row in ordered:
        if row.semester != current:
            current = row.semester
            lines += [
                "",
                semester_title(current),
                "",
                SECTION_AUTHORITY,
                "",
                "| 부서 | 직책 | 이름 |",
                "| --- | --- | --- |",
            ]
        lines.append(
            f"| {_cell(row.department)} | {_row_cell(row.position)} | {_cell(row.member_name)} |"
        )
    return "\n".join(lines).rstrip() + "\n"


def write_roster_doc(rows: Sequence[StaffSemester]) -> Path | None:
    """Write the note atomically, or delete it when there are no rows.

    노트를 한 번에 쓰고, 명단이 0행이면 파일을 지운다.
    """
    path = roster_doc_path()
    if not rows:
        path.unlink(missing_ok=True)
        return None
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f".{path.name}.tmp")
    temp.write_text(render_roster_doc(rows), encoding="utf-8")
    os.replace(temp, path)
    return path


def _delete_indexed_roster(path: Path) -> None:
    """Remove the note's chunks and manifest entry after its file is gone.

    파일이 없어진 뒤 노트의 청크와 매니페스트 항목을 지운다.
    """
    from api.app.ingest.lock import ingest_lock
    from api.app.ingest.metadata import doc_id_for
    from api.app.ingest.pipeline import flush_manifest, load_manifest
    from api.app.rag.qdrant_store import delete_doc

    target = path.resolve()
    with ingest_lock():
        manifest = load_manifest()
        keys = [key for key in manifest if Path(key).resolve() == target]
        for key in keys:
            manifest.pop(key, None)
        if keys:
            flush_manifest(manifest)
        ids = {doc_id_for(key) for key in keys} or {doc_id_for(str(path))}
        for doc_id in ids:
            delete_doc(doc_id)


def _index_roster_doc(path: Path | None) -> object | None:
    """Index the rewritten file through the normal single-file pipeline.

    다시 쓴 파일을 보통 단일 파일 인제스트 파이프라인으로 색인한다.
    """
    from api.app.ingest.pipeline import run_ingest_file

    if path is None or not path.exists():
        _delete_indexed_roster(roster_doc_path())
        return None
    report = run_ingest_file(path)
    if report.errors:
        # Only the count: an error text can quote the roster names.
        # 개수만: 오류 글이 명단 이름을 인용할 수 있다.
        log.warning("roster doc index failed", errors=len(report.errors))
    return report


async def refresh_roster_doc(
    factory: async_sessionmaker[AsyncSession], *, index: bool = True
) -> RosterDocSync:
    """Read all roster rows, rewrite the note, and index it; never raises.

    명단 전체를 읽어 노트를 다시 쓰고 색인한다. 예외를 내지 않는다.
    """
    async with _REFRESH_LOCK:
        try:
            async with factory() as session:
                rows = await list_roster(session, None)
            path = write_roster_doc(rows)
        except Exception as exc:  # noqa: BLE001 — background work must not crash
            log.error("roster doc write failed", error=type(exc).__name__)
            return RosterDocSync(path=None, report=None, ok=False)
        if not index:
            return RosterDocSync(path=path, report=None, ok=True)
        try:
            report = await asyncio.to_thread(_index_roster_doc, path)
        except Exception as exc:  # noqa: BLE001 — background work must not crash
            log.error("roster doc index failed", error=type(exc).__name__)
            return RosterDocSync(path=path, report=None, ok=False)
        ok = not bool(getattr(report, "errors", []))
        return RosterDocSync(path=path, report=report, ok=ok)
