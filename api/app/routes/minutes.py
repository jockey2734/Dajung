"""Meeting minutes: the list, one meeting, its source and its history (ADR-048).

회의록: 목록, 회의 한 건, 원문, 수정 기록 (ADR-048).

Who sees what (운하 2027-01-02):
- The page, the list and the minutes themselves: every 집행부 account, also next
  semester's.
- The source (the memo now; the transcript and audio later): only accounts linked on
  the roster of the meeting's semester, and the owner, who can also write any
  semester's minutes (운하 2027-01-02). Nobody else gets it, 회장 included.
A meeting keeps the semester it was made in, so its date can only move inside that
semester; otherwise a date edit would hand the source to another semester's roster.

누가 무엇을 보나 (운하 2027-01-02):
- 페이지·목록·회의록 본문: 집행부 계정 모두. 다음 학기 집행부도 본다.
- 원문(지금은 메모, 나중에는 전사문과 음성): 그 회의 학기의 명단에 연결된 계정과
  운영자만. 운영자는 어느 학기의 회의록이든 쓸 수 있다 (운하 2027-01-02). 그 밖의 사람은
  회장이라도 받지 못한다.
회의는 만들 때의 학기를 그대로 가진다. 그래서 날짜는 그 학기 안에서만 옮길 수 있다. 아니면
날짜를 고쳐 원문을 다른 학기 명단에 넘길 수 있다.
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal, cast

from fastapi import APIRouter, BackgroundTasks, Depends, Path, Query, Response
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from api.app.activities.vocab import semester_of
from api.app.core.clock import KST, semester_label
from api.app.core.config import settings
from api.app.core.deps import AdminUser, CurrentUser, SessionDep, StaffUser
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.core.roles import OWNER, is_executive
from api.app.created_files import download_name
from api.app.db.base import get_session_factory
from api.app.db.models import MeetingMinutes, StaffSemester, User
from api.app.downloads import record_download
from api.app.jobs import minutes_draft
from api.app.minutes import draft, final, store
from api.app.roster_doc import DEPARTMENT_ORDER, POSITION_ORDER
from api.app.routes.files import file_response
from api.app.schemas.admin_roster import SEMESTER_PATTERN
from api.app.schemas.minutes import (
    IndexStatus,
    MinutesBody,
    MinutesCreate,
    MinutesDraftOut,
    MinutesDraftStart,
    MinutesFinalize,
    MinutesListItem,
    MinutesOut,
    MinutesRosterMember,
    MinutesRosterOut,
    MinutesSourceUpdate,
    MinutesStatusOut,
    MinutesUpdate,
    MinutesVersionOut,
    MinutesVersionSummary,
)

log = get_logger(__name__)


def _require_enabled() -> None:
    """While the switch is off the routes below answer 404, whoever asks.

    스위치가 꺼져 있으면 아래 경로는 누가 물어도 404를 낸다.
    """
    if not settings.minutes_enabled:
        raise ApiError(404, "minutes_disabled", "회의록 기능이 꺼져 있습니다.")


# The web shell asks the status on every page load, so it sits outside the switch.
# main.py registers it first: /minutes/status must not be read as /minutes/{id}.
# 웹 셸이 페이지를 열 때마다 상태를 물으므로 스위치 밖에 둔다. main.py가 이쪽을 먼저
# 등록한다. /minutes/status가 /minutes/{id}로 읽히면 안 된다.
status_router = APIRouter(prefix="/minutes", tags=["minutes"])
router = APIRouter(prefix="/minutes", tags=["minutes"], dependencies=[Depends(_require_enabled)])

SessionFactoryDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)]

# Saves by the same person inside this window stay one version, so the page can save
# as it is typed into without filling the history.
# 같은 사람이 이 시간 안에 한 저장은 한 판으로 친다. 화면이 적는 대로 저장해도 수정 기록이
# 넘치지 않는다.
SAME_VERSION_WINDOW = timedelta(minutes=10)

# What one version of the minutes is made of.
# 회의록의 한 판을 이루는 것.
_STATE_KEYS = ("meeting_date", "kind", "title", "agenda", "attendees")


def minutes_now() -> datetime:
    return datetime.now(UTC)


async def _archive[T](call: Callable[..., T], *args: Any) -> T:
    """Run an archive call off the event loop; a missing disk is a 503, not a crash.

    아카이브 호출을 이벤트 루프 밖에서 돌린다. 디스크가 없으면 죽지 않고 503을 낸다.
    """
    try:
        return await run_in_threadpool(call, *args)
    except store.MinutesArchiveError as exc:
        raise ApiError(
            503, "archive_unavailable", "회의록 저장소를 쓸 수 없습니다. 운영자에게 알려 주세요."
        ) from exc


async def _may_write(session: AsyncSession, current: User, semester: str) -> bool:
    """Whether this account writes that semester's minutes and reads their source.

    이 계정이 그 학기의 회의록을 쓰고 원문을 볼 수 있는지.
    """
    if current.role == OWNER:
        return True
    linked = select(StaffSemester.id).where(
        StaffSemester.semester == semester, StaffSemester.user_id == current.id
    )
    return (await session.execute(linked.limit(1))).first() is not None


async def _row_or_404(
    session: AsyncSession, minutes_id: uuid.UUID, *, lock: bool = False
) -> MeetingMinutes:
    """The row; lock=True makes other writers of these minutes wait until the commit.

    행. lock=True면 이 회의록을 쓰려는 다른 요청이 커밋까지 기다린다.
    A save that lands while the Word and PDF are being built would otherwise be half lost.
    그러지 않으면 Word와 PDF를 만드는 사이에 들어온 저장이 반쯤 사라진다.
    """
    row = await session.get(MeetingMinutes, minutes_id, with_for_update=lock or None)
    if row is None:
        raise ApiError(404, "minutes_not_found", "회의록을 찾을 수 없습니다.")
    return row


async def _load(row: MeetingMinutes) -> tuple[store.Meta, store.Body]:
    return await _archive(store.read, row.semester, row.id.hex)


async def _names(session: AsyncSession, ids: set[str]) -> dict[str, str]:
    wanted = [uuid.UUID(value) for value in ids]
    users = (await session.execute(select(User).where(User.id.in_(wanted)))).scalars()
    return {str(user.id): user.nickname or user.name for user in users}


def _body(raw: store.Body) -> MinutesBody:
    try:
        return MinutesBody.model_validate(raw)
    except ValidationError as exc:
        raise ApiError(
            503, "archive_unavailable", "회의록 저장소를 쓸 수 없습니다. 운영자에게 알려 주세요."
        ) from exc


_BODY_PARTS = ("content", "todos", "etc")


def _without_evidence(body: MinutesBody) -> MinutesBody:
    """For a reader who may not see the source: no pointers into it either.

    원문을 볼 수 없는 사람에게는 원문을 가리키는 값도 주지 않는다.
    """
    hidden = body.model_copy(deep=True)
    for line in (*hidden.content, *hidden.todos, *hidden.etc):
        line.evidence = None
    return hidden


def _keep_evidence(before: store.Body, after: store.Body) -> None:
    """Put back the evidence of lines an editor who never saw it sent without it.

    근거를 받지 못한 사람이 저장하면 근거가 빠져 온다. 글이 그대로인 줄에는 되돌려 둔다.
    """
    for part in _BODY_PARTS:
        known = {line["text"]: line["evidence"] for line in before[part]}
        for line in after[part]:
            line["evidence"] = known.get(line["text"])


def _memo_rev(memo: str) -> str:
    return hashlib.sha256(memo.encode("utf-8")).hexdigest()[:16]


def _changed_elsewhere() -> ApiError:
    return ApiError(
        409,
        "minutes_conflict",
        "그 사이 다른 곳에서 고친 내용이 있습니다. 새로 불러온 뒤 다시 고쳐 주세요.",
    )


async def _out(
    session: AsyncSession, current: User, row: MeetingMinutes, meta: store.Meta, body: store.Body
) -> MinutesOut:
    can_see_source = await _may_write(session, current, row.semester)
    memo = await _archive(store.read_memo, row.semester, row.id.hex) if can_see_source else None
    names = await _names(session, {str(meta["saved_by"])})
    shown = _body(body)
    return MinutesOut(
        id=row.id,
        meeting_date=row.meeting_date,
        semester=row.semester,
        kind=meta["kind"],
        title=row.title,
        status=meta["status"],
        agenda=meta["agenda"],
        attendees=meta["attendees"],
        body=shown if can_see_source else _without_evidence(shown),
        version=int(meta["version"]),
        saved_at=datetime.fromisoformat(str(meta["saved_at"])),
        saved_by_name=names.get(str(meta["saved_by"])),
        created_at=row.created_at,
        updated_at=row.updated_at,
        can_see_source=can_see_source,
        finalized_at=row.finalized_at,
        final_outdated=row.finalized_at is not None
        and meta.get("final_saved_at") != meta["saved_at"],
        index_status=cast(IndexStatus | None, row.index_status),
        memo=memo,
        memo_rev=None if memo is None else _memo_rev(memo),
    )


@status_router.get("/status")
async def minutes_status(current: CurrentUser) -> MinutesStatusOut:
    """Whether this account gets the 회의록 page: the switch is on and it is 집행부.

    이 계정에 회의록 페이지를 보일지: 스위치가 켜져 있고 집행부일 때만.
    """
    return MinutesStatusOut(enabled=settings.minutes_enabled and is_executive(current.role))


@router.get("/roster")
async def get_roster(
    current: StaffUser,
    session: SessionDep,
    semester: Annotated[str | None, Query(pattern=SEMESTER_PATTERN)] = None,
) -> MinutesRosterOut:
    """The semester's roster for the attendance checks: names, departments, positions.

    출석 체크에 쓰는 그 학기 명단: 이름·부서·직책. 계정 id와 이메일은 넣지 않는다.
    """
    wanted = semester or semester_label(minutes_now())
    rows = list(
        (
            await session.execute(select(StaffSemester).where(StaffSemester.semester == wanted))
        ).scalars()
    )

    def rank(row: StaffSemester) -> tuple[int, str, int, str]:
        department = (
            DEPARTMENT_ORDER.index(row.department)
            if row.department in DEPARTMENT_ORDER
            else len(DEPARTMENT_ORDER)
        )
        position = (
            POSITION_ORDER.index(row.position)
            if row.position in POSITION_ORDER
            else len(POSITION_ORDER)
        )
        return department, row.department, position, row.member_name

    return MinutesRosterOut(
        semester=wanted,
        can_write=await _may_write(session, current, wanted),
        members=[
            MinutesRosterMember(
                name=row.member_name, department=row.department, position=row.position
            )
            for row in sorted(rows, key=rank)
        ],
    )


@router.get("")
async def list_minutes(current: StaffUser, session: SessionDep) -> list[MinutesListItem]:
    rows = (
        await session.execute(
            select(MeetingMinutes).order_by(
                MeetingMinutes.meeting_date.desc(), MeetingMinutes.created_at.desc()
            )
        )
    ).scalars()
    return [MinutesListItem.model_validate(row) for row in rows]


@router.post("", status_code=201)
async def create_minutes(
    payload: MinutesCreate, current: StaffUser, session: SessionDep
) -> MinutesOut:
    """Start the minutes of one meeting.

    회의 한 건의 회의록을 시작한다.
    Only an account on that semester's roster, or the owner, may: the maker has to be able
    to read the source they put in.
    그 학기 명단에 연결된 계정과 운영자만 만들 수 있다. 만든 사람이 자기가 넣은 원문을 볼 수 있어야
    한다.
    """
    semester = semester_of(payload.meeting_date)
    if not await _may_write(session, current, semester):
        raise ApiError(
            403,
            "minutes_roster_required",
            "이 학기 집행부 명단에 계정이 연결된 사람만 회의록을 쓸 수 있습니다. "
            "운영자에게 알려 주세요.",
        )
    now = minutes_now()
    minutes_id = uuid.uuid4()
    title = payload.title or (
        f"{payload.meeting_date.isoformat()} {store.KIND_LABELS[payload.kind]}"
    )
    meta: store.Meta = {
        "id": minutes_id.hex,
        "semester": semester,
        "meeting_date": payload.meeting_date.isoformat(),
        "kind": payload.kind,
        "title": title,
        "status": "draft",
        "agenda": list(payload.agenda),
        "attendees": [person.model_dump() for person in payload.attendees],
        "created_by": str(current.id),
        "created_at": now.isoformat(),
        "version": 1,
        "saved_at": now.isoformat(),
        "saved_by": str(current.id),
    }
    body = MinutesBody().model_dump()
    await _archive(store.create, meta, body)
    row = MeetingMinutes(
        id=minutes_id,
        meeting_date=payload.meeting_date,
        semester=semester,
        kind=payload.kind,
        title=title,
        status="draft",
        attendee_count=len(payload.attendees),
        todo_total=0,
        todo_done=0,
        version=1,
        created_by=current.id,
        updated_by=current.id,
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    await session.commit()
    return await _out(session, current, row, meta, body)


@router.get("/{minutes_id}")
async def get_minutes(minutes_id: uuid.UUID, current: StaffUser, session: SessionDep) -> MinutesOut:
    row = await _row_or_404(session, minutes_id)
    meta, body = await _load(row)
    return await _out(session, current, row, meta, body)


def _state(meta: store.Meta, body: store.Body) -> dict[str, Any]:
    return {**{key: meta[key] for key in _STATE_KEYS}, "body": body}


async def _save(
    session: AsyncSession,
    row: MeetingMinutes,
    meta: store.Meta,
    body: store.Body,
    before: dict[str, Any],
    editor: uuid.UUID,
    *,
    new_version: bool = False,
) -> None:
    """Write a changed state to the archive and its row; `before` goes to the history.

    바뀐 상태를 아카이브와 행에 쓴다. `before`는 수정 기록으로 간다.
    """
    now = minutes_now()
    recent = now - datetime.fromisoformat(str(meta["saved_at"])) < SAME_VERSION_WINDOW
    previous: dict[str, Any] | None = None
    # What was confirmed stays in the history as it was.
    # 확정한 내용은 그대로 수정 기록에 남긴다.
    confirmed = meta.get("final_saved_at") == meta["saved_at"]
    if new_version or confirmed or not (meta["saved_by"] == str(editor) and recent):
        previous = {
            "version": meta["version"],
            "saved_at": meta["saved_at"],
            "saved_by": meta["saved_by"],
            **before,
        }
        meta["version"] = int(meta["version"]) + 1
    meta["saved_at"] = now.isoformat()
    meta["saved_by"] = str(editor)
    await _archive(store.save, meta, body, previous)

    todos = body["todos"]
    row.meeting_date = date.fromisoformat(str(meta["meeting_date"]))
    row.kind = meta["kind"]
    row.title = meta["title"]
    row.attendee_count = len(meta["attendees"])
    row.todo_total = len(todos)
    row.todo_done = sum(1 for todo in todos if todo["done"])
    row.version = int(meta["version"])
    row.updated_by = editor
    row.updated_at = now
    await session.commit()


@router.patch("/{minutes_id}")
async def update_minutes(
    minutes_id: uuid.UUID, changes: MinutesUpdate, current: StaffUser, session: SessionDep
) -> MinutesOut:
    """Change the meeting's details or the minutes; fields left out stay as they are.

    회의 정보나 회의록을 고친다. 보내지 않은 항목은 그대로 둔다.
    """
    row = await _row_or_404(session, minutes_id, lock=True)
    meta, body = await _load(row)
    before = _state(meta, body)

    if changes.meeting_date is not None:
        if semester_of(changes.meeting_date) != row.semester:
            raise ApiError(
                400,
                "validation",
                "학기가 달라지는 날짜로는 바꿀 수 없습니다. 새 회의록을 만들어 주세요.",
            )
        meta["meeting_date"] = changes.meeting_date.isoformat()
    if changes.kind is not None:
        meta["kind"] = changes.kind
    if changes.title is not None:
        meta["title"] = changes.title
    if changes.agenda is not None:
        meta["agenda"] = list(changes.agenda)
    if changes.attendees is not None:
        meta["attendees"] = [person.model_dump() for person in changes.attendees]
    new_body = changes.body.model_dump() if changes.body is not None else body
    if changes.body is not None and not await _may_write(session, current, row.semester):
        _keep_evidence(body, new_body)

    if _state(meta, new_body) != before:
        if changes.base_saved_at is not None and changes.base_saved_at != datetime.fromisoformat(
            str(meta["saved_at"])
        ):
            raise _changed_elsewhere()
        await _save(session, row, meta, new_body, before, current.id)
    return await _out(session, current, row, meta, new_body)


async def _source_row(
    session: AsyncSession, minutes_id: uuid.UUID, current: User
) -> MeetingMinutes:
    row = await _row_or_404(session, minutes_id, lock=True)
    if not await _may_write(session, current, row.semester):
        raise ApiError(
            403, "minutes_source_forbidden", "원문은 그 학기 집행부와 운영자만 볼 수 있습니다."
        )
    return row


@router.patch("/{minutes_id}/source")
async def update_source(
    minutes_id: uuid.UUID, changes: MinutesSourceUpdate, current: StaffUser, session: SessionDep
) -> MinutesOut:
    """Save the memo. Only that semester's roster may read or write the source.

    메모를 저장한다. 원문은 그 학기 명단의 사람만 읽고 쓴다.
    """
    row = await _source_row(session, minutes_id, current)
    if changes.base_memo_rev is not None:
        stored = await _archive(store.read_memo, row.semester, row.id.hex)
        if stored != changes.memo and _memo_rev(stored) != changes.base_memo_rev:
            raise _changed_elsewhere()
    await _archive(store.write_memo, row.semester, row.id.hex, changes.memo)
    meta, body = await _load(row)
    return await _out(session, current, row, meta, body)


@router.get("/{minutes_id}/versions")
async def list_versions(
    minutes_id: uuid.UUID, current: StaffUser, session: SessionDep
) -> list[MinutesVersionSummary]:
    """Who saved which version and when, newest first.

    어느 판을 누가 언제 저장했는지, 최신부터.
    """
    row = await _row_or_404(session, minutes_id)
    meta, _ = await _load(row)
    earlier = await _archive(store.versions, row.semester, row.id.hex)
    names = await _names(session, {str(item["saved_by"]) for item in [meta, *earlier]})
    return [
        MinutesVersionSummary(
            version=int(item["version"]),
            saved_at=datetime.fromisoformat(str(item["saved_at"])),
            saved_by_name=names.get(str(item["saved_by"])),
            current=item is meta,
        )
        for item in [meta, *earlier]
    ]


@router.get("/{minutes_id}/versions/{version}")
async def get_version(
    minutes_id: uuid.UUID,
    version: Annotated[int, Path(ge=1, le=9999)],
    current: StaffUser,
    session: SessionDep,
) -> MinutesVersionOut:
    row = await _row_or_404(session, minutes_id)
    meta, body = await _load(row)
    if version == int(meta["version"]):
        found: dict[str, Any] = {**meta, "body": body}
    else:
        earlier = await _archive(store.read_version, row.semester, row.id.hex, version)
        if earlier is None:
            raise ApiError(404, "minutes_version_not_found", "그 판을 찾을 수 없습니다.")
        found = earlier
    names = await _names(session, {str(found["saved_by"])})
    shown = _body(found["body"])
    if not await _may_write(session, current, row.semester):
        shown = _without_evidence(shown)
    return MinutesVersionOut(
        version=int(found["version"]),
        saved_at=datetime.fromisoformat(str(found["saved_at"])),
        saved_by_name=names.get(str(found["saved_by"])),
        meeting_date=found["meeting_date"],
        kind=found["kind"],
        title=found["title"],
        agenda=found["agenda"],
        attendees=found["attendees"],
        body=shown,
    )


@router.get("/{minutes_id}/draft")
async def draft_state(
    minutes_id: uuid.UUID, current: StaffUser, session: SessionDep
) -> MinutesDraftOut:
    await _source_row(session, minutes_id, current)
    return minutes_draft.state_of(minutes_id)


@router.post("/{minutes_id}/draft", status_code=202)
async def start_draft(
    minutes_id: uuid.UUID,
    asked: MinutesDraftStart,
    current: StaffUser,
    session: SessionDep,
    factory: SessionFactoryDep,
) -> MinutesDraftOut:
    """Write the minutes from the memo in the background, as a new version.

    메모로 회의록을 뒤에서 쓴다. 새 판으로 저장한다.
    """
    row = await _source_row(session, minutes_id, current)
    memo = await _archive(store.read_memo, row.semester, row.id.hex)
    if not memo.strip():
        raise ApiError(400, "minutes_memo_empty", "메모를 먼저 적어 주세요.")
    if len(memo) > settings.minutes_draft_max_chars:
        raise ApiError(
            400,
            "minutes_memo_too_long",
            f"메모가 {settings.minutes_draft_max_chars:,}자를 넘어 초안을 쓸 수 없습니다. "
            "줄인 뒤 다시 눌러 주세요.",
        )
    meta, _ = await _load(row)
    started_from = datetime.fromisoformat(str(meta["saved_at"]))
    if asked.base_saved_at != started_from or asked.base_memo_rev != _memo_rev(memo):
        raise _changed_elsewhere()
    user_id = current.id

    async def work() -> None:
        try:
            written = await draft.write_draft(
                memo,
                date.fromisoformat(str(meta["meeting_date"])),
                store.KIND_LABELS[str(meta["kind"])],
                list(meta["agenda"]),
            )
        except draft.DraftCutOffError as exc:
            raise ApiError(
                400,
                "minutes_memo_too_long",
                "메모에 담긴 내용이 많아 초안을 끝까지 쓰지 못했습니다. "
                "메모를 줄인 뒤 다시 눌러 주세요.",
            ) from exc
        await _save_draft(factory, minutes_id, user_id, started_from, written)

    if minutes_draft.busy():
        raise ApiError(
            409,
            "minutes_draft_busy",
            "지금 다른 초안을 쓰고 있습니다. 끝난 뒤 다시 눌러 주세요.",
        )
    return minutes_draft.start(minutes_id, work)


async def _save_draft(
    factory: async_sessionmaker[AsyncSession],
    minutes_id: uuid.UUID,
    user_id: uuid.UUID,
    started_from: datetime,
    written: draft.Draft,
) -> None:
    async with factory() as session:
        row = await _row_or_404(session, minutes_id, lock=True)
        meta, body = await _load(row)
        if datetime.fromisoformat(str(meta["saved_at"])) != started_from:
            raise ApiError(
                409,
                "minutes_conflict",
                "초안을 쓰는 동안 회의록이 고쳐져 초안을 넣지 않았습니다. 다시 눌러 주세요.",
            )
        before = _state(meta, body)
        # An agenda a person wrote stays.
        # 사람이 적은 안건은 그대로 둔다.
        meta["agenda"] = meta["agenda"] or written.agenda
        # Its own version always, or a draft right after typing would replace the typed
        # minutes without a trace.
        # 언제나 새 판으로. 아니면 방금 손으로 쓴 회의록이 흔적 없이 초안으로 바뀐다.
        await _save(
            session, row, meta, written.body.model_dump(), before, user_id, new_version=True
        )


@router.post("/{minutes_id}/final")
async def finalize_minutes(
    minutes_id: uuid.UUID,
    asked: MinutesFinalize,
    background: BackgroundTasks,
    current: StaffUser,
    session: SessionDep,
    factory: SessionFactoryDep,
) -> MinutesOut:
    """Confirm the minutes as they are now: Word, PDF, and search in the background.

    지금의 회의록을 확정한다: Word, PDF, 그리고 뒤에서 검색.
    Pressed again after an edit, it does the same for the edited minutes (운하 2027-01-02).
    고친 뒤 다시 누르면 고친 회의록으로 같은 일을 한다 (운하 2027-01-02).
    """
    row = await _row_or_404(session, minutes_id, lock=True)
    meta, body = await _load(row)
    if asked.base_saved_at != datetime.fromisoformat(str(meta["saved_at"])):
        raise _changed_elsewhere()
    if not any(body[part] for part in _BODY_PARTS):
        raise ApiError(400, "minutes_empty", "회의록에 적힌 내용이 없어 확정할 수 없습니다.")
    now = minutes_now().astimezone(UTC)
    meta.update(
        status="final",
        final_title=meta["title"],
        final_saved_at=meta["saved_at"],
        finalized_at=now.isoformat(),
        finalized_by=str(current.id),
    )
    try:
        await _archive(final.write_files, meta, body, now.astimezone(KST).date().isoformat())
    except ApiError:
        raise
    except Exception as exc:
        log.error("minutes files failed", minutes_id=str(minutes_id), error=type(exc).__name__)
        raise ApiError(
            500, "minutes_files_failed", "Word와 PDF를 만들지 못해 확정하지 않았습니다."
        ) from exc
    await _archive(store.write_meta, meta)
    row.status = "final"
    row.finalized_at = now
    row.index_status = "pending"
    await session.commit()
    background.add_task(final.index_final, row.semester, minutes_id, now, factory)
    return await _out(session, current, row, meta, body)


@router.get("/{minutes_id}/files/{file_format}")
async def download_final(
    minutes_id: uuid.UUID,
    file_format: Literal["docx", "pdf"],
    current: StaffUser,
    session: SessionDep,
) -> FileResponse:
    """The confirmed minutes as Word or PDF, for every 집행부 account.

    확정한 회의록을 Word나 PDF로. 집행부 계정 모두가 받는다.
    """
    row = await _row_or_404(session, minutes_id)
    path = await _archive(final.file_path, row.semester, row.id.hex, file_format)
    if row.finalized_at is None or path is None:
        raise ApiError(404, "file_missing", "확정한 파일이 없습니다.")
    meta, _ = await _load(row)
    name = download_name(str(meta["final_title"]), file_format)
    await record_download(session, current.id, "document", str(minutes_id), name)
    return file_response(path, name)


@router.delete("/{minutes_id}", status_code=204)
async def delete_minutes(
    minutes_id: uuid.UUID, current: AdminUser, session: SessionDep
) -> Response:
    """Take the minutes off the page. The folder stays on the archive disk.

    회의록을 화면에서 지운다. 폴더는 아카이브 디스크에 남는다.
    """
    row = await _row_or_404(session, minutes_id, lock=True)
    if row.finalized_at is not None:
        # Before the row goes: if this fails the minutes stay and can be deleted again.
        # 행을 지우기 전에. 실패하면 회의록이 남아 다시 지울 수 있다.
        try:
            await run_in_threadpool(final.drop_from_search, row.semester, row.id.hex)
        except Exception as exc:
            raise ApiError(
                503,
                "qdrant_down",
                "검색에서 빼지 못해 지우지 않았습니다. 잠시 뒤 다시 해 주세요.",
            ) from exc
    await _archive(
        store.mark_deleted, row.semester, row.id.hex, minutes_now().isoformat(), str(current.id)
    )
    await session.delete(row)
    await session.commit()
    return Response(status_code=204)
