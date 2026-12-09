"""Read, save, create, restore and hide versions of curated notes (ADR-036).

정리 노트 읽기·저장·만들기·되돌리기·판 숨기기 (ADR-036).

The file under data/knowledge/ is the truth. Every web write first keeps any server-side
hand edit as a "server_edit" version, then writes a full copy of the new content to the
history and replaces the file. Hiding a version only logs a "hide" event; its file stays.
data/knowledge/ 아래 파일이 진실이다. 웹 쓰기는 먼저 서버에서 손으로 고친 내용을
'server_edit' 판으로 남기고, 새 내용의 전체 사본을 기록에 쓴 뒤 파일을 바꾼다. 판 숨김은
'hide' 사건만 남기고 파일은 그대로 둔다.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import yaml

from api.app.core.logging import get_logger
from api.app.ingest.metadata import parse_frontmatter
from api.app.notes.paths import (
    FOLDER_DOC_TYPES,
    is_restricted,
    new_note_path,
    note_id,
    notes_root,
)
from api.app.notes.store import (
    History,
    Version,
    append_event,
    content_hash,
    load_history,
    notes_lock,
    record_version,
    snapshot_text,
)

log = get_logger(__name__)

MAX_BODY_CHARS = 100_000
CONFLICT_MESSAGE = "다른 사람이 먼저 고쳤습니다. 새로고침한 뒤 다시 저장하세요."
_SEMESTER = re.compile(r"^\d{4}(?:-[12])?$")


class NoteInvalidError(ValueError):
    """Input breaks a limit; the message is shown to the editor.

    입력이 한도를 넘는다. 메시지는 편집자에게 보인다.
    """


class NoteConflictError(Exception):
    """The file changed since the editor loaded it.

    편집자가 불러온 뒤 파일이 바뀌었다.
    """


class NoteExistsError(Exception):
    """A note with that name already exists.

    같은 이름의 노트가 이미 있다.
    """


class NoteVersionError(Exception):
    """No such version, or the action does not apply to it (e.g. hiding the current one).

    그런 판이 없거나, 그 판에는 할 수 없는 일이다 (예: 현재 판 숨기기).
    """


@dataclass
class Note:
    path: Path
    frontmatter: dict[str, Any]
    body: str
    hash: str
    history: History

    @property
    def doc_id(self) -> str:
        return note_id(self.path)

    @property
    def folder(self) -> str:
        return self.path.parent.relative_to(notes_root()).as_posix()

    @property
    def semester(self) -> str:
        value = self.frontmatter.get("semester")
        return "" if value is None else str(value)

    @property
    def restricted(self) -> bool:
        return is_restricted(self.frontmatter)

    @property
    def saved(self) -> Version | None:
        """The last web version, if the file still matches it (no later hand edit).

        파일이 아직 마지막 웹 판과 같으면 그 판 (뒤에 손으로 고치지 않았을 때).
        """
        current = self.history.current()
        return current if current is not None and current.hash == self.hash else None


def read_note(path: Path) -> Note:
    text = path.read_text(encoding="utf-8")
    frontmatter, body = parse_frontmatter(text)
    return Note(
        path=path,
        frontmatter=frontmatter,
        body=body,
        hash=content_hash(text),
        history=load_history(path),
    )


def compose(frontmatter: dict[str, Any], body: str, semester: str) -> str:
    """The file text: the kept frontmatter with the edited semester, then the body.

    파일 내용: 그대로 둔 frontmatter(학기만 고침) + 본문.
    """
    meta = dict(frontmatter)
    if semester:
        meta["semester"] = semester
    else:
        meta.pop("semester", None)
    head = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False)
    return f"---\n{head}---\n\n{body.strip()}\n"


def _check(body: str, semester: str) -> None:
    if len(body) > MAX_BODY_CHARS:
        raise NoteInvalidError(f"본문은 {MAX_BODY_CHARS:,}자까지입니다.")
    if not body.strip():
        raise NoteInvalidError("본문을 적어 주세요.")
    if semester and not _SEMESTER.match(semester):
        raise NoteInvalidError("학기는 2026-1처럼 적어 주세요 (연도만 적어도 됩니다).")


def _write(path: Path, text: str) -> None:
    # Write beside the note and swap in one step, so a reader never sees half a file.
    # 노트 옆에 쓰고 한 번에 바꿔, 읽는 쪽이 반쪽 파일을 보지 않게 한다.
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _keep_server_state(path: Path) -> None:
    """Log the file as a server_edit version when no version holds it yet.

    파일 내용을 담은 판이 아직 없으면 server_edit 판으로 남긴다.
    """
    text = path.read_text(encoding="utf-8")
    current = load_history(path).current()
    if current is None or current.hash != content_hash(text):
        record_version(path, text, kind="server_edit")


def _actor(user_id: str, name: str | None) -> tuple[str, str | None]:
    return (user_id, name)


def save_note(
    path: Path, *, user_id: str, user_name: str | None, base_hash: str, body: str, semester: str
) -> Version:
    _check(body, semester)
    with notes_lock():
        text = path.read_text(encoding="utf-8")
        if content_hash(text) != base_hash:
            raise NoteConflictError
        _keep_server_state(path)
        frontmatter, _ = parse_frontmatter(text)
        new = compose(frontmatter, body, semester)
        version = record_version(path, new, kind="save", by=_actor(user_id, user_name))
        _write(path, new)
    log.info("note saved", note=path.relative_to(notes_root()).as_posix(), version=version.id)
    return version


def create_note(
    folder: str, name: str, *, user_id: str, user_name: str | None, body: str, semester: str
) -> tuple[Path, Version]:
    path = new_note_path(folder, name)
    _check(body, semester)
    frontmatter: dict[str, Any] = {
        "doc_type": FOLDER_DOC_TYPES.get(folder, "misc"),
        "role": "general",
        "sensitivity": "low",
        "requires_hitl": False,
    }
    text = compose(frontmatter, body, semester)
    with notes_lock():
        if path.exists():
            raise NoteExistsError
        version = record_version(path, text, kind="create", by=_actor(user_id, user_name))
        _write(path, text)
    log.info("note created", note=path.relative_to(notes_root()).as_posix(), version=version.id)
    return path, version


def restore_note(
    path: Path, version_id: str, *, user_id: str, user_name: str | None, can_see_hidden: bool
) -> Version:
    with notes_lock():
        target = load_history(path).get(version_id)
        if target is None or (target.hidden and not can_see_hidden):
            raise NoteVersionError("그 판을 찾을 수 없습니다.")
        _keep_server_state(path)
        text = snapshot_text(path, target)
        version = record_version(
            path, text, kind="restore", by=_actor(user_id, user_name), restored_from=target.id
        )
        _write(path, text)
    log.info("note restored", note=path.relative_to(notes_root()).as_posix(), version=version.id)
    return version


def hide_version(path: Path, version_id: str, *, user_id: str) -> None:
    with notes_lock():
        history = load_history(path)
        target = history.get(version_id)
        if target is None or target.hidden:
            raise NoteVersionError("그 판을 찾을 수 없습니다.")
        if target is history.current():
            raise NoteVersionError("현재 판은 지울 수 없습니다.")
        append_event(
            path,
            {
                "type": "hide",
                "version": version_id,
                "by_id": user_id,
                "at": datetime.now(UTC).isoformat(),
            },
        )
    log.info(
        "note version hidden", note=path.relative_to(notes_root()).as_posix(), version=version_id
    )


def unhide_version(path: Path, version_id: str, *, user_id: str) -> None:
    with notes_lock():
        target = load_history(path).get(version_id)
        if target is None or not target.hidden:
            raise NoteVersionError("그 판을 찾을 수 없습니다.")
        append_event(
            path,
            {
                "type": "unhide",
                "version": version_id,
                "by_id": user_id,
                "at": datetime.now(UTC).isoformat(),
            },
        )
    log.info(
        "note version unhidden", note=path.relative_to(notes_root()).as_posix(), version=version_id
    )


def visible_versions(history: History, *, can_see_hidden: bool) -> list[Version]:
    """Newest first; hidden versions only for the owner.

    최신부터. 숨긴 판은 owner에게만.
    """
    return [v for v in reversed(history.versions) if can_see_hidden or not v.hidden]
