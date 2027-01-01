"""Files made inside an answer, kept in the 다정 archive (운하 2027-01-01).

답 안에서 만든 파일과 그 보관처인 다정 아카이브 (운하 2027-01-01).

A create request ends as one folder: `<archive>/created/YYYY/MM/<id>/` with
`document.md` (title and body, no citation markers), `document.docx`,
`document.pdf`, and `meta.json`. The message row keeps only a small record
(`metadata.created_file`); the path is worked out from its id and date.

제작 요청 하나는 폴더 하나로 끝난다: `<archive>/created/연/월/<id>/` 안에 `document.md`
(제목과 본문, 인용 번호 없음), `document.docx`, `document.pdf`, `meta.json`. 메시지 행에는
작은 기록(`metadata.created_file`)만 남고, 경로는 id와 날짜로 계산한다.

The archive root must hold a marker file. Live mounts the 500GB disk there; if the
disk is missing Docker leaves an empty folder on the system disk, and nothing may be
written into that (운하 2027-01-01).

아카이브 뿌리에는 표식 파일이 있어야 한다. 라이브는 그 자리에 500GB 디스크를 붙인다.
디스크가 없으면 Docker가 시스템 디스크에 빈 폴더를 남기는데, 거기에는 쓰면 안 된다
(운하 2027-01-01).
"""

from __future__ import annotations

import json
import re
import uuid
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.export_docx import build_document_docx
from api.app.export_pdf import build_document_pdf

log = get_logger(__name__)

MARKER_NAME = ".dajung-archive"
FILE_FORMATS = ("docx", "pdf")
DEFAULT_TITLE = "다정 문서"
TITLE_MAX_CHARS = 60
REFERENCES_HEADING = "참고 자료"

_FILE_ID = re.compile(r"^[0-9a-f]{32}$")
_DATE = re.compile(r"^(\d{4})-(\d{2})-\d{2}$")
_TITLE_LINE = re.compile(r"^#\s+(.+?)\s*#*\s*$")
_HEADING = re.compile(r"^(#{1,6})(\s)")
_FENCE = re.compile(r"^\s*(```|~~~)")
# A citation marker with the blank before it; a Markdown link "[1](…)" is left alone.
# 인용 번호와 그 앞의 빈칸. Markdown 링크 "[1](…)"는 건드리지 않는다.
_CITATION = re.compile(r"[ \t]*\[\d{1,3}\](?!\()")
_UNSAFE_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')

Reference = dict[str, str]


class ArchiveError(Exception):
    """The archive cannot take a file right now (no marker, or nothing was built).

    아카이브가 지금 파일을 받을 수 없다 (표식이 없거나 만들어진 파일이 없다).
    """


def new_file_id() -> str:
    return uuid.uuid4().hex


def _folder(file_id: str, created_on: str) -> Path:
    """The folder of one created file; refuses ids and dates that are not ours.

    만든 파일 하나의 폴더. 우리가 만든 모양이 아닌 id와 날짜는 거절한다.
    """
    date = _DATE.match(created_on)
    if _FILE_ID.match(file_id) is None or date is None:
        raise ArchiveError("malformed file id or date")
    return settings.archive_dir / "created" / date.group(1) / date.group(2) / file_id


def without_citations(text: str) -> str:
    """The text without its citation markers; code blocks are left as written.

    인용 번호를 뺀 글. 코드 블록 안은 쓴 그대로 둔다.
    """
    out: list[str] = []
    fenced = False
    for line in text.split("\n"):
        if _FENCE.match(line):
            fenced = not fenced
        elif not fenced:
            line = _CITATION.sub("", line)
        out.append(line)
    return "\n".join(out)


def split_title(markdown: str, fallback: str) -> tuple[str, str]:
    """The document's title and the body under it.

    문서의 제목과 그 아래 본문.
    The model is told to open with `# 제목`; without that line the request itself,
    cut short, is the title.
    모델은 `# 제목`으로 시작하라는 지시를 받는다. 그 줄이 없으면 요청을 짧게 자른 것이
    제목이다.
    """
    lines = markdown.strip().split("\n")
    first = _TITLE_LINE.match(lines[0]) if lines else None
    if first is not None:
        title, body = first.group(1), "\n".join(lines[1:])
    else:
        title, body = fallback, markdown
    title = " ".join(without_citations(title).replace("*", "").split())[:TITLE_MAX_CHARS]
    return title.strip() or DEFAULT_TITLE, body.strip()


def promote_headings(body: str) -> str:
    """Lift the body's headings so its top level is `#`; the files size them from there.

    본문의 제목을 가장 높은 것이 `#`가 되도록 올린다. 파일은 거기서부터 크기를 정한다.
    """
    lines = body.split("\n")
    fenced = False
    levels: list[tuple[int, int]] = []
    for index, line in enumerate(lines):
        if _FENCE.match(line):
            fenced = not fenced
        elif not fenced and (heading := _HEADING.match(line)):
            levels.append((index, len(heading.group(1))))
    shift = min((level for _, level in levels), default=1) - 1
    if shift <= 0:
        return body
    for index, _ in levels:
        lines[index] = lines[index][shift:]
    return "\n".join(lines)


def references_for(citations: Sequence[dict[str, Any]]) -> list[Reference]:
    """The sources a document drew on, by name and place, in citation order.

    문서가 참고한 자료를 이름과 위치로, 인용 순서대로.
    A made file is the exception to "no source names in exported files": it lists
    them (운하 2027-01-01).
    만든 파일은 "내보낸 파일에 자료 이름을 넣지 않는다"의 예외다: 자료 이름을 적는다
    (운하 2027-01-01).
    """
    out: list[Reference] = []
    for citation in citations:
        if citation.get("kind", "doc") != "doc":
            continue
        reference = {
            "name": str(citation.get("source_file", "")),
            "locator": str(citation.get("locator", "")),
        }
        if reference["name"] and reference not in out:
            out.append(reference)
    return out


def merge_references(earlier: Sequence[Reference], later: Sequence[Reference]) -> list[Reference]:
    """A revised document keeps the earlier version's sources and adds its own.

    고친 문서는 앞 버전의 참고 자료를 그대로 두고 새로 쓴 것을 더한다.
    """
    out = [dict(reference) for reference in earlier]
    out.extend(dict(reference) for reference in later if reference not in out)
    return out


def reference_label(reference: Reference) -> str:
    locator = reference.get("locator", "").strip()
    return f"{reference['name']} ({locator})" if locator else reference["name"]


def reply_text(title: str, *, grounded: bool) -> str:
    """The chat reply for a made file; written by code, never by the model.

    만든 파일에 대한 채팅 답 글. 모델이 아니라 코드가 쓴다.
    """
    made = f"'{title}' 문서를 만들었어요."
    return made if grounded else f"{made} 찾은 자료 없이 대화 내용으로 만들었어요."


def download_name(title: str, file_format: str) -> str:
    stem = " ".join(_UNSAFE_NAME.sub(" ", title).split()).strip(". ") or DEFAULT_TITLE
    return f"{stem}.{file_format}"


def save(
    *,
    title: str,
    body: str,
    references: Sequence[Reference],
    created_on: str,
    asked_format: str | None,
    previous: dict[str, Any] | None,
    session_id: str,
    message_id: str,
) -> dict[str, Any]:
    """Build the files, write the folder, and return the record for the message row.

    파일을 만들고 폴더에 쓴 뒤, 메시지 행에 남길 기록을 돌려준다.
    Runs in a worker thread: building a PDF takes a moment.
    작업 스레드에서 돈다: PDF를 만드는 데 잠깐 걸린다.
    """
    root = settings.archive_dir
    if not (root / MARKER_NAME).is_file():
        raise ArchiveError("archive marker missing")
    file_id = new_file_id()
    folder = _folder(file_id, created_on)
    clean_body = without_citations(body)
    shown_body = promote_headings(clean_body)
    builders: tuple[tuple[str, Callable[..., bytes]], ...] = (
        ("docx", build_document_docx),
        ("pdf", build_document_pdf),
    )
    labels = [reference_label(reference) for reference in references]
    built: dict[str, bytes] = {}
    for file_format, build in builders:
        try:
            built[file_format] = build(title, created_on, shown_body, labels)
        except Exception as exc:
            # One format failing still leaves the other to download.
            # 한 형식이 실패해도 다른 형식은 받을 수 있다.
            log.error("created file format failed", file_format=file_format, error=str(exc))
    if not built:
        raise ArchiveError("no file format could be built")

    folder.mkdir(parents=True, exist_ok=False)
    (folder / "document.md").write_text(f"# {title}\n\n{clean_body}\n", encoding="utf-8")
    for file_format, data in built.items():
        (folder / f"document.{file_format}").write_bytes(data)
    version = int(previous.get("version", 1)) + 1 if previous else 1
    record: dict[str, Any] = {
        "id": file_id,
        "title": title,
        "version": version,
        "replaces": previous.get("id") if previous else None,
        "formats": list(built),
        "format": asked_format if asked_format in built else None,
        "created_on": created_on,
    }
    meta = {
        **record,
        "session_id": session_id,
        "message_id": message_id,
        "references": [dict(reference) for reference in references],
    }
    (folder / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return record


def _existing_folder(record: dict[str, Any]) -> Path | None:
    try:
        folder = _folder(str(record.get("id", "")), str(record.get("created_on", "")))
    except ArchiveError:
        return None
    return folder if folder.is_dir() else None


def stored_path(record: dict[str, Any], file_format: str) -> Path | None:
    """Where one format of a made file sits, or None when it is not there.

    만든 파일의 한 형식이 놓인 자리. 없으면 None.
    """
    folder = _existing_folder(record)
    if folder is None or file_format not in FILE_FORMATS:
        return None
    path = folder / f"document.{file_format}"
    return path if path.is_file() else None


def _read(folder: Path) -> tuple[str, list[Reference]] | None:
    try:
        markdown = (folder / "document.md").read_text(encoding="utf-8")
        meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    raw = meta.get("references") if isinstance(meta, dict) else None
    references = [
        {"name": str(item.get("name", "")), "locator": str(item.get("locator", ""))}
        for item in (raw if isinstance(raw, list) else [])
        if isinstance(item, dict) and item.get("name")
    ]
    return markdown, references


def load_previous(record: dict[str, Any]) -> dict[str, Any] | None:
    """An earlier made file as the next request needs it, or None when it is gone.

    다음 요청에 필요한 만큼의 앞 파일. 없어졌으면 None.
    """
    folder = _existing_folder(record)
    stored = _read(folder) if folder is not None else None
    if stored is None:
        return None
    markdown, references = stored
    return {
        "id": str(record["id"]),
        "title": str(record.get("title", DEFAULT_TITLE)),
        "version": int(record.get("version", 1)),
        "markdown": markdown.strip(),
        "references": references,
    }


def preview_markdown(record: dict[str, Any]) -> str | None:
    """What the card's preview shows: the body, then the sources. The card has the title.

    카드의 미리 보기에 나오는 글: 본문, 그다음 참고 자료. 제목은 카드에 있다.
    """
    folder = _existing_folder(record)
    stored = _read(folder) if folder is not None else None
    if stored is None:
        return None
    markdown, references = stored
    _, body = split_title(markdown, DEFAULT_TITLE)
    if references:
        listed = "\n".join(
            f"{number}. {reference_label(reference)}"
            for number, reference in enumerate(references, start=1)
        )
        body = f"{body}\n\n## {REFERENCES_HEADING}\n\n{listed}"
    return body + "\n"
