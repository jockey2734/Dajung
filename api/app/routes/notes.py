"""Curated notes editor routes (ADR-036).

정리 자료 웹 편집 라우트 (ADR-036).

Every 집행부 account edits and creates normal notes. Owner and president edit
restricted notes, restore old versions and hide them; only the owner sees and
un-hides hidden versions. 현재_정보.md is not here: the 정보 page owns it.
Research notes (tea, coffee, equipment folders) are read-only for everyone but the
owner: no save, create, restore or hide (운하 2026-12-16, ADR-036 amendment).
집행부 누구나 일반 노트를 고치고 만든다. owner·회장은 제한 노트 편집, 옛 판 되돌리기·
숨기기. 숨긴 판을 보고 되살리는 것은 owner만. 현재_정보.md는 정보 페이지 몫이다.
연구 노트(차·커피·다구 폴더)는 owner가 아니면 읽기만 한다: 저장·생성·되돌리기·숨기기
없음 (운하 2026-12-16, ADR-036 개정).
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, BackgroundTasks
from starlette.concurrency import run_in_threadpool

from api.app.core.deps import AdminUser, OwnerUser, StaffUser
from api.app.core.errors import ApiError
from api.app.core.roles import OWNER, PRESIDENT
from api.app.db.models import User
from api.app.ingest.metadata import parse_frontmatter
from api.app.notes.indexing import reindex_note
from api.app.notes.paths import NoteNameError, find_note, is_locked_folder, note_folders
from api.app.notes.service import (
    CONFLICT_MESSAGE,
    Note,
    NoteConflictError,
    NoteExistsError,
    NoteInvalidError,
    NoteVersionError,
    create_note,
    hide_version,
    read_note,
    restore_note,
    save_note,
    unhide_version,
    visible_versions,
)
from api.app.notes.store import Version, snapshot_text
from api.app.schemas.notes import (
    NoteCreate,
    NoteOut,
    NoteUpdate,
    NoteVersionOut,
    NoteVersionSummary,
)

router = APIRouter(prefix="/notes", tags=["notes"])

LOCKED_MESSAGE = "차·커피·다구 연구 노트는 운하만 고칠 수 있습니다."


def _is_admin(user: User) -> bool:
    return user.role in (OWNER, PRESIDENT)


def _can_write(folder: str, user: User) -> bool:
    return user.role == OWNER or not is_locked_folder(folder)


def _require_write(folder: str, user: User) -> None:
    """Refuse any change to a research-note folder from anyone but the owner.

    owner가 아니면 연구 노트 폴더의 어떤 변경도 거절한다.
    """
    if not _can_write(folder, user):
        raise ApiError(403, "note_locked", LOCKED_MESSAGE)


def _name(user: User) -> str | None:
    return user.nickname or user.name


def _out(note: Note, viewer: User) -> NoteOut:
    saved = note.saved
    current = note.history.current()
    return NoteOut(
        doc_id=note.doc_id,
        folder=note.folder,
        name=note.path.stem,
        semester=note.semester,
        body=note.body,
        content_hash=note.hash,
        restricted=note.restricted,
        saved_at=saved.saved_at if saved else None,
        saved_by_name=saved.by_name if saved else None,
        index_status=current.index_status if current is not None and saved is current else None,
        can_edit=_can_write(note.folder, viewer),
        can_restore=_is_admin(viewer) and _can_write(note.folder, viewer),
        can_hide=_is_admin(viewer) and _can_write(note.folder, viewer),
        can_see_hidden=viewer.role == OWNER,
    )


def _open(doc_id: str, viewer: User) -> Note:
    """The note, or 404; restricted notes are 403 below owner and president.

    노트를 연다. 없으면 404, 제한 노트는 owner·회장이 아니면 403.
    """
    path = find_note(doc_id)
    if path is None:
        raise ApiError(404, "note_not_found", "노트를 찾을 수 없습니다.")
    note = read_note(path)
    if note.restricted and not _is_admin(viewer):
        raise ApiError(403, "note_forbidden", "이 노트는 회장·owner만 볼 수 있습니다.")
    return note


def _version_error(exc: NoteVersionError) -> ApiError:
    message = str(exc) or "그 판을 찾을 수 없습니다."
    status = 409 if "현재 판" in message else 404
    return ApiError(status, "note_version", message)


@router.get("/folders")
async def get_folders(current: StaffUser) -> list[str]:
    """Folders this account may create notes in.

    이 계정이 새 노트를 만들 수 있는 폴더.
    """
    return [folder for folder in note_folders() if _can_write(folder, current)]


@router.post("", status_code=201)
async def post_note(
    body: NoteCreate, background_tasks: BackgroundTasks, current: StaffUser
) -> NoteOut:
    _require_write(body.folder, current)
    try:
        path, version = await run_in_threadpool(
            lambda: create_note(
                body.folder,
                body.name,
                user_id=str(current.id),
                user_name=_name(current),
                body=body.body,
                semester=body.semester.strip(),
            )
        )
    except (NoteNameError, NoteInvalidError) as exc:
        raise ApiError(422, "note_invalid", str(exc)) from exc
    except NoteExistsError as exc:
        raise ApiError(409, "note_exists", "같은 이름의 노트가 이미 있습니다.") from exc
    background_tasks.add_task(reindex_note, path, version.id)
    return _out(read_note(path), current)


@router.get("/{doc_id}")
async def get_note(doc_id: str, current: StaffUser) -> NoteOut:
    return _out(_open(doc_id, current), current)


@router.put("/{doc_id}")
async def put_note(
    doc_id: str, body: NoteUpdate, background_tasks: BackgroundTasks, current: StaffUser
) -> NoteOut:
    note = _open(doc_id, current)
    _require_write(note.folder, current)
    try:
        version = await run_in_threadpool(
            lambda: save_note(
                note.path,
                user_id=str(current.id),
                user_name=_name(current),
                base_hash=body.base_hash,
                body=body.body,
                semester=body.semester.strip(),
            )
        )
    except NoteConflictError as exc:
        raise ApiError(409, "note_conflict", CONFLICT_MESSAGE) from exc
    except NoteInvalidError as exc:
        raise ApiError(422, "note_invalid", str(exc)) from exc
    background_tasks.add_task(reindex_note, note.path, version.id)
    return _out(read_note(note.path), current)


def _summary(v: Version) -> NoteVersionSummary:
    return NoteVersionSummary(
        version_id=v.id,
        saved_at=v.saved_at,
        saved_by_name=v.by_name,
        kind=v.kind,
        restored_from=v.restored_from,
        hidden=v.hidden,
    )


@router.get("/{doc_id}/versions")
async def get_versions(doc_id: str, current: StaffUser) -> list[NoteVersionSummary]:
    note = _open(doc_id, current)
    return [
        _summary(v) for v in visible_versions(note.history, can_see_hidden=current.role == OWNER)
    ]


@router.get("/{doc_id}/versions/{version_id}")
async def get_one_version(doc_id: str, version_id: str, current: StaffUser) -> NoteVersionOut:
    note = _open(doc_id, current)
    v = note.history.get(version_id)
    if v is None or (v.hidden and current.role != OWNER):
        raise ApiError(404, "note_version", "그 판을 찾을 수 없습니다.")
    frontmatter, body = parse_frontmatter(snapshot_text(note.path, v))
    semester = frontmatter.get("semester")
    return NoteVersionOut(
        version_id=v.id,
        saved_at=v.saved_at,
        saved_by_name=v.by_name,
        kind=v.kind,
        semester="" if semester is None else str(semester),
        body=body,
    )


@router.post("/{doc_id}/versions/{version_id}/restore")
async def post_restore(
    doc_id: str, version_id: str, background_tasks: BackgroundTasks, current: AdminUser
) -> NoteOut:
    note = _open(doc_id, current)
    _require_write(note.folder, current)
    try:
        version = await run_in_threadpool(
            lambda: restore_note(
                note.path,
                version_id,
                user_id=str(current.id),
                user_name=_name(current),
                can_see_hidden=current.role == OWNER,
            )
        )
    except NoteVersionError as exc:
        raise _version_error(exc) from exc
    background_tasks.add_task(reindex_note, note.path, version.id)
    return _out(read_note(note.path), current)


async def _toggle(
    doc_id: str, version_id: str, current: User, *, hide: bool
) -> list[NoteVersionSummary]:
    note = _open(doc_id, current)
    _require_write(note.folder, current)
    path: Path = note.path
    action = hide_version if hide else unhide_version
    try:
        await run_in_threadpool(lambda: action(path, version_id, user_id=str(current.id)))
    except NoteVersionError as exc:
        raise _version_error(exc) from exc
    return await get_versions(doc_id, current)


@router.post("/{doc_id}/versions/{version_id}/hide")
async def post_hide(doc_id: str, version_id: str, current: AdminUser) -> list[NoteVersionSummary]:
    return await _toggle(doc_id, version_id, current, hide=True)


@router.post("/{doc_id}/versions/{version_id}/unhide")
async def post_unhide(doc_id: str, version_id: str, current: OwnerUser) -> list[NoteVersionSummary]:
    return await _toggle(doc_id, version_id, current, hide=False)
