"""Meeting minutes on the 다정 archive: one folder per meeting (ADR-048).

다정 아카이브의 회의록: 회의 하나에 폴더 하나 (ADR-048).

`<archive>/minutes/<semester>/<id>/` holds `meta.json` (date, kind, title, agenda,
attendees, who saved last), `minutes.json` (the body as the page edits it),
`minutes.md` (the same as a readable document), `memo.md` (the source notes) and
`history/NNNN.json` (earlier versions). Attendee names live here only; the database
row keeps what the list and the permission check need.

`<archive>/minutes/<학기>/<id>/` 안에 `meta.json`(날짜·종류·제목·안건·참석자·마지막 저장),
`minutes.json`(화면이 고치는 본문), `minutes.md`(같은 내용을 읽기 좋은 문서로), `memo.md`(원문
메모), `history/NNNN.json`(지난 판)이 놓인다. 참석자 이름은 여기에만 있고, DB 행은 목록과
권한 확인에 필요한 것만 둔다.

The semester folder never changes: a meeting's date may only move inside its semester,
because the semester decides who reads the source.
학기 폴더는 바뀌지 않는다. 학기가 원문을 볼 사람을 정하므로 회의 날짜는 그 학기 안에서만
옮길 수 있다.
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

from api.app.core.config import settings
from api.app.created_files import MARKER_NAME

KIND_LABELS = {"regular": "정기 회의", "urgent": "긴급 회의", "other": "기타"}

_ID = re.compile(r"^[0-9a-f]{32}$")
_SEMESTER = re.compile(r"^\d{4}-[12]$")
_VERSION_FILE = re.compile(r"^(\d{4})\.json$")

Meta = dict[str, Any]
Body = dict[str, Any]


class MinutesArchiveError(Exception):
    """The archive cannot serve this meeting right now (no marker, or an unreadable folder).

    아카이브가 지금 이 회의를 다룰 수 없다 (표식이 없거나 폴더를 읽을 수 없다).
    """


def folder(semester: str, minutes_id: str) -> Path:
    """The folder of one meeting; refuses semesters and ids that are not ours.

    회의 하나의 폴더. 우리가 만든 모양이 아닌 학기와 id는 거절한다.
    """
    if _SEMESTER.match(semester) is None or _ID.match(minutes_id) is None:
        raise MinutesArchiveError("malformed semester or id")
    return settings.archive_dir / "minutes" / semester / minutes_id


def require_archive() -> None:
    # Without the marker the mount is missing, and nothing may be written there.
    # 표식이 없으면 디스크가 안 붙은 것이고, 거기에는 쓰면 안 된다.
    if not (settings.archive_dir / MARKER_NAME).is_file():
        raise MinutesArchiveError("archive marker missing")


def write_text(path: Path, text: str) -> None:
    # Write beside the file and swap, so a crash never leaves half a file.
    # 옆에 쓰고 바꿔치기한다. 중간에 죽어도 반쪽 파일이 남지 않는다.
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(text, encoding="utf-8")
    os.replace(temporary, path)


def _write_json(path: Path, data: dict[str, Any]) -> None:
    write_text(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def _read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise MinutesArchiveError(f"unreadable {path.name}") from exc
    if not isinstance(data, dict):
        raise MinutesArchiveError(f"unexpected {path.name}")
    return data


def _as_typed(text: str) -> str:
    return text


def render_sections(
    meta: Meta,
    body: Body,
    *,
    literal: Callable[[str], str] = _as_typed,
    boxes: tuple[str, str] = ("[ ]", "[x]"),
) -> str:
    """The minutes below their title, in the club form's order with 할 일 added.

    제목 아래의 회의록. 동아리 양식의 순서에 할 일 칸을 더했다.
    literal: how typed text is written, for a reader that takes Markdown marks seriously.
    literal: 적은 글을 쓰는 방법. Markdown 기호를 알아듣는 쪽에 쓴다.
    """

    def listed(items: list[str]) -> list[str]:
        return [f"- {item}" for item in items] if items else ["(없음)"]

    def texts(part: str) -> list[str]:
        return [literal(str(line["text"])) for line in body[part]]

    names = [literal(str(person["name"])) for person in meta["attendees"]]
    todos = []
    for todo, text in zip(body["todos"], texts("todos"), strict=True):
        extra = [literal(str(todo[key])) for key in ("department", "due") if todo[key]]
        todos.append(f"{boxes[1 if todo['done'] else 0]} " + " · ".join([text, *extra]))
    lines = [
        f"- 날짜: {meta['meeting_date']}",
        f"- 종류: {KIND_LABELS.get(str(meta['kind']), str(meta['kind']))}",
        "",
        "## 회의안건",
        "",
        *listed([literal(str(item)) for item in meta["agenda"]]),
        "",
        "## 출석부",
        "",
        f"{', '.join(names)} ({len(names)}명)" if names else "(없음)",
        "",
        "## 회의내용",
        "",
        *listed(texts("content")),
        "",
        "## 할 일",
        "",
        *listed(todos),
        "",
        "## 그 외",
        "",
        *listed(texts("etc")),
    ]
    return "\n".join(lines) + "\n"


def render_markdown(meta: Meta, body: Body) -> str:
    return f"# {meta['title']} 회의록\n\n{render_sections(meta, body)}"


def _write_current(target: Path, meta: Meta, body: Body) -> None:
    _write_json(target / "minutes.json", body)
    write_text(target / "minutes.md", render_markdown(meta, body))
    _write_json(target / "meta.json", meta)


def create(meta: Meta, body: Body) -> None:
    """Make the folder of a new meeting.

    새 회의의 폴더를 만든다.
    """
    require_archive()
    target = folder(str(meta["semester"]), str(meta["id"]))
    try:
        target.mkdir(parents=True, exist_ok=False)
    except OSError as exc:
        raise MinutesArchiveError("cannot make the folder") from exc
    _write_current(target, meta, body)


def write_meta(meta: Meta) -> None:
    require_archive()
    _write_json(folder(str(meta["semester"]), str(meta["id"])) / "meta.json", meta)


def read(semester: str, minutes_id: str) -> tuple[Meta, Body]:
    target = folder(semester, minutes_id)
    return _read_json(target / "meta.json"), _read_json(target / "minutes.json")


def save(meta: Meta, body: Body, previous: dict[str, Any] | None) -> None:
    """Write the current state; `previous` is the version it replaces, kept in history.

    지금 상태를 쓴다. `previous`는 밀려나는 판이고 history에 남긴다.
    """
    require_archive()
    target = folder(str(meta["semester"]), str(meta["id"]))
    if not target.is_dir():
        raise MinutesArchiveError("folder missing")
    if previous is not None:
        history = target / "history"
        history.mkdir(exist_ok=True)
        _write_json(history / f"{int(previous['version']):04d}.json", previous)
    _write_current(target, meta, body)


def versions(semester: str, minutes_id: str) -> list[dict[str, Any]]:
    """Earlier versions, newest first. The current one is in meta.json, not here.

    지난 판을 최신부터. 지금 판은 여기가 아니라 meta.json에 있다.
    """
    history = folder(semester, minutes_id) / "history"
    if not history.is_dir():
        return []
    found = sorted(
        (path for path in history.iterdir() if _VERSION_FILE.match(path.name)), reverse=True
    )
    return [_read_json(path) for path in found]


def read_version(semester: str, minutes_id: str, version: int) -> dict[str, Any] | None:
    path = folder(semester, minutes_id) / "history" / f"{version:04d}.json"
    return _read_json(path) if path.is_file() else None


def read_memo(semester: str, minutes_id: str) -> str:
    path = folder(semester, minutes_id) / "memo.md"
    try:
        return path.read_text(encoding="utf-8") if path.is_file() else ""
    except OSError as exc:
        raise MinutesArchiveError("unreadable memo.md") from exc


def write_memo(semester: str, minutes_id: str, memo: str) -> None:
    require_archive()
    target = folder(semester, minutes_id)
    if not target.is_dir():
        raise MinutesArchiveError("folder missing")
    write_text(target / "memo.md", memo)


def mark_deleted(semester: str, minutes_id: str, deleted_at: str, deleted_by: str) -> None:
    """Note the deletion in meta.json. The folder stays on the disk.

    지운 사실을 meta.json에 적는다. 폴더는 디스크에 남는다.
    """
    require_archive()
    target = folder(semester, minutes_id)
    meta = _read_json(target / "meta.json")
    meta["deleted_at"] = deleted_at
    meta["deleted_by"] = deleted_by
    _write_json(target / "meta.json", meta)
