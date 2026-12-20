"""Where curated notes live and which of them the editor may touch (ADR-036).

정리 노트의 위치와 편집기가 다룰 수 있는 노트 (ADR-036).
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from api.app.core.config import settings
from api.app.ingest.metadata import (
    CURRENT_INFO_FILENAME,
    ROSTER_DOC_FILENAME,
    curated_dir,
    doc_id_for,
)

# Old versions sit in a dot folder, which ingest never reads, so they stay out of answers.
# 옛 판은 점 폴더에 둔다. 인제스트가 읽지 않아 답변에 나오지 않는다.
HISTORY_DIRNAME = ".history"
MAX_NAME_CHARS = 40

# The doc_type a new note gets from its folder, matching the existing notes.
# 새 노트가 폴더에서 받는 doc_type. 기존 노트와 같다.
FOLDER_DOC_TYPES = {
    "budget": "budget",
    "checklists": "checklist",
    "coffee": "coffee_knowledge",
    "equipment": "equipment",
    "handover": "handover",
    "history": "misc",
    "rules": "operation_rule",
    "tea": "tea_knowledge",
}

_BAD_NAME = re.compile(r"[\\/:*?\"<>|\x00-\x1f]")


class NoteNameError(ValueError):
    """A new note's folder or name is not allowed; the message is shown to the editor.

    새 노트의 폴더·이름이 허용되지 않는다. 메시지는 편집자에게 보인다.
    """


def notes_root() -> Path:
    return curated_dir()


def history_root() -> Path:
    return notes_root() / HISTORY_DIRNAME


def history_dir(path: Path) -> Path:
    """data/knowledge/tea/녹차.md -> data/knowledge/.history/tea/녹차/.

    노트 하나의 기록 폴더.
    """
    relative = path.relative_to(notes_root())
    return history_root() / relative.parent / relative.stem


def is_editable(path: Path) -> bool:
    """A Markdown note under data/knowledge/, outside dot folders, not 현재_정보.md.

    data/knowledge/ 아래 점 폴더 밖의 마크다운 노트. 현재_정보.md는 정보 페이지 몫.
    """
    try:
        relative = path.relative_to(notes_root())
    except ValueError:
        return False
    if path.suffix != ".md" or path.name in (CURRENT_INFO_FILENAME, ROSTER_DOC_FILENAME):
        return False
    return not any(part.startswith(".") for part in relative.parts)


def list_notes() -> list[Path]:
    root = notes_root()
    if not root.is_dir():
        return []
    return sorted(p for p in root.rglob("*.md") if p.is_file() and is_editable(p))


def note_id(path: Path) -> str:
    """The same doc_id as the manifest, Qdrant and the files page.

    매니페스트·Qdrant·자료 목록과 같은 doc_id.
    """
    return doc_id_for(str(path))


def find_note(doc_id: str) -> Path | None:
    return next((p for p in list_notes() if note_id(p) == doc_id), None)


def note_folders() -> list[str]:
    root = notes_root()
    if not root.is_dir():
        return []
    return sorted(p.name for p in root.iterdir() if p.is_dir() and not p.name.startswith("."))


def new_note_path(folder: str, name: str) -> Path:
    """Validate a new note's folder and name and return its path.

    새 노트의 폴더·이름을 검사하고 경로를 돌려준다.
    """
    if folder not in note_folders():
        raise NoteNameError("그 폴더는 없습니다.")
    stem = name.strip().removesuffix(".md").strip()
    if not stem:
        raise NoteNameError("노트 이름을 적어 주세요.")
    if len(stem) > MAX_NAME_CHARS:
        raise NoteNameError(f"노트 이름은 {MAX_NAME_CHARS}자까지입니다.")
    if stem.startswith(".") or ".." in stem or _BAD_NAME.search(stem):
        raise NoteNameError("노트 이름에 쓸 수 없는 글자가 있습니다.")
    path = notes_root() / folder / f"{stem.replace(' ', '_')}.md"
    if not is_editable(path):
        raise NoteNameError("그 이름은 쓸 수 없습니다.")
    return path


def is_locked_folder(folder: str) -> bool:
    """Research-note folders only the owner may change (ADR-036 amendment 2026-12-16).

    owner만 바꿀 수 있는 연구 노트 폴더 (ADR-036 개정 2026-12-16).
    """
    return folder.split("/", 1)[0] in settings.notes_locked_folders


def is_restricted(frontmatter: dict[str, Any]) -> bool:
    """Owner and president only: restricted notes and high-sensitivity notes.

    owner·회장만: 제한 노트와 민감도 높음 노트.
    """
    return bool(frontmatter.get("restricted")) or frontmatter.get("sensitivity") == "high"
