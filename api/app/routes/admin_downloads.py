"""관리: pick shared files and read the download record (ADR-042, 운하 2026-12-25).

관리: 공유 파일 고르기와 내려받기 기록 보기 (ADR-042, 운하 2026-12-25).

Owner and 회장 (AdminUser), as 운하 decided: "owner and 회장 see the list in 관리".
The picker shows file names with the file list's category and `비고` tags as they are;
the person picking decides. One rule is enforced: a file tagged `PII-정제필요` can be
shared by 회장 only (운하 2027-01-01: "other files need to be shared by the president").
운하의 결정대로 owner와 회장(AdminUser)만. 선택기는 파일 이름과 파일 목록의
카테고리·`비고` 태그를 그대로 보여 주고, 공유할지는 고르는 사람이 정한다. 막는 규칙은
하나다: `PII-정제필요` 태그가 붙은 파일은 회장만 공유한다 (운하 2027-01-01).
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from api.app.core.deps import AdminUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.roles import PRESIDENT
from api.app.db.models import FileDownload, SharedFile, User
from api.app.downloads import (
    PERSONAL_DATA_TAG,
    THUMBNAIL_MAX_PX,
    ShareError,
    browse,
    president_only,
    relative_key,
    shareable_file,
    stored_file,
)
from api.app.routes.shared_files import picture_response
from api.app.schemas.downloads import (
    AdminSharedFileListOut,
    AdminSharedFileOut,
    BrowseFileOut,
    BrowseOut,
    DownloadLogEntryOut,
    DownloadLogOut,
    SharedFileCreate,
)

router = APIRouter(prefix="/admin", tags=["admin"])

# The record list shows the latest rows; older ones stay in the table.
# 기록 목록은 최근 줄만 보인다. 오래된 줄도 표에는 남는다.
MAX_LOG_ROWS = 500


async def _admin_view(session: SessionDep, row: SharedFile) -> AdminSharedFileOut:
    path = await run_in_threadpool(stored_file, row.path)
    adder = await session.get(User, row.added_by)
    name = row.path.rsplit("/", 1)[-1]
    return AdminSharedFileOut(
        id=row.id,
        name=name,
        path=row.path,
        note=row.note,
        ext=name.rsplit(".", 1)[-1].lower() if "." in name else "",
        size=path.stat().st_size if path is not None else None,
        available=path is not None,
        added_by=adder.name if adder is not None else "",
        created_at=row.created_at,
    )


@router.get("/shared-files")
async def list_shared_files(current: AdminUser, session: SessionDep) -> AdminSharedFileListOut:
    """Every picked file, including ones that went missing from disk.

    골라 둔 파일 전부. 디스크에서 사라진 것도 보인다.
    """
    rows = (
        (await session.execute(select(SharedFile).order_by(SharedFile.created_at.desc())))
        .scalars()
        .all()
    )
    return AdminSharedFileListOut(files=[await _admin_view(session, row) for row in rows])


@router.get("/shared-files/browse")
async def browse_files(
    current: AdminUser,
    session: SessionDep,
    path: Annotated[str, Query(max_length=1024)] = "",
) -> BrowseOut:
    """One server folder for the picker: subfolders, shareable files, tags, shared state.

    선택기용 서버 폴더 하나: 하위 폴더, 공유할 수 있는 파일, 태그, 이미 공유했는지.
    """
    try:
        result = await run_in_threadpool(browse, path)
    except ShareError as exc:
        raise ApiError(422, "bad_path", str(exc)) from exc
    shared = {
        row.path: row.id
        for row in (
            await session.execute(
                select(SharedFile).where(SharedFile.path.in_([f.path for f in result.files]))
            )
        ).scalars()
    }
    return BrowseOut(
        path=result.path,
        folders=result.folders,
        files=[
            BrowseFileOut(
                name=f.name,
                path=f.path,
                ext=f.name.rsplit(".", 1)[-1].lower() if "." in f.name else "",
                size=f.size,
                category=f.category,
                tags=f.tags,
                shared_id=shared.get(f.path),
                can_share=current.role == PRESIDENT or PERSONAL_DATA_TAG not in f.tags,
            )
            for f in result.files
        ],
    )


@router.get("/shared-files/thumbnail")
async def picker_thumbnail(
    current: AdminUser, path: Annotated[str, Query(min_length=1, max_length=1024)]
) -> Response:
    """A small picture for the picker, so the right file is shared.

    알맞은 파일을 공유하도록 선택기에 보여 주는 작은 그림.
    Only files the picker lists, and a personal-data picture only for 회장, who alone
    may share it.
    선택기에 나오는 파일만 준다. 개인정보가 든 그림은 공유할 수 있는 회장에게만 준다.
    """
    try:
        target = await run_in_threadpool(shareable_file, path)
    except ShareError as exc:
        raise ApiError(404, "no_thumbnail", "미리 볼 수 없는 파일입니다.") from exc
    if current.role != PRESIDENT and await run_in_threadpool(president_only, target):
        raise ApiError(404, "no_thumbnail", "미리 볼 수 없는 파일입니다.")
    return await picture_response(target, THUMBNAIL_MAX_PX)


@router.post("/shared-files", status_code=201)
async def add_shared_file(
    body: SharedFileCreate, current: AdminUser, session: SessionDep
) -> AdminSharedFileOut:
    """Share one server file with 집행부 and up.

    서버 파일 하나를 집행부 이상에게 공유한다.
    """
    try:
        path = await run_in_threadpool(shareable_file, body.path)
    except ShareError as exc:
        raise ApiError(422, "bad_path", str(exc)) from exc
    if current.role != PRESIDENT and await run_in_threadpool(president_only, path):
        raise ApiError(403, "president_only", "개인정보가 든 파일은 회장만 공유할 수 있습니다.")
    note = (body.note or "").strip() or None
    row = SharedFile(path=relative_key(path), note=note, added_by=current.id)
    session.add(row)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise ApiError(409, "already_shared", "이미 공유한 파일입니다.") from exc
    await session.refresh(row)
    return await _admin_view(session, row)


@router.delete("/shared-files/{file_id}", status_code=204)
async def remove_shared_file(file_id: uuid.UUID, current: AdminUser, session: SessionDep) -> None:
    """Stop sharing a file; the file and the download record stay.

    공유를 멈춘다. 파일과 내려받기 기록은 남는다.
    """
    row = await session.get(SharedFile, file_id)
    if row is None:
        raise ApiError(404, "file_not_found", "공유한 파일을 찾을 수 없습니다.")
    await session.delete(row)
    await session.commit()


@router.get("/downloads")
async def list_downloads(
    current: AdminUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=MAX_LOG_ROWS)] = 200,
) -> DownloadLogOut:
    """Who downloaded which original, newest first.

    누가 어떤 원본을 받았는지, 최근 것부터.
    """
    rows = (
        await session.execute(
            select(FileDownload, User)
            .join(User, User.id == FileDownload.user_id)
            .order_by(FileDownload.created_at.desc())
            .limit(limit)
        )
    ).all()
    return DownloadLogOut(
        entries=[
            DownloadLogEntryOut(
                id=log.id,
                created_at=log.created_at,
                kind=log.kind,
                file_name=log.file_name,
                user_name=user.name,
                user_email=user.email,
                user_role=user.role,
            )
            for log, user in rows
        ]
    )
