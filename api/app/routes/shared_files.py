"""Shared files for 집행부: the list, the download and picture thumbnails (ADR-042).

집행부용 공유 파일: 목록, 내려받기, 그림 미리 보기 (ADR-042).

The owner or 회장 picks each file in 관리 (routes/admin_downloads.py); 집행부 and up
see only what was picked and still exists. The server path never leaves the api.
owner나 회장이 관리에서 파일을 하나씩 고른다 (routes/admin_downloads.py). 집행부
이상은 골라졌고 아직 있는 파일만 본다. 서버 경로는 api 밖으로 나가지 않는다.
"""

from __future__ import annotations

import asyncio
import pathlib
import uuid

from fastapi import APIRouter, Response
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from api.app.core.deps import SessionDep, StaffUser
from api.app.core.errors import ApiError
from api.app.db.models import SharedFile
from api.app.downloads import (
    PREVIEW_MAX_PX,
    THUMBNAIL_EXTENSIONS,
    THUMBNAIL_MAX_PX,
    record_download,
    stored_file,
    thumbnail,
)
from api.app.routes.files import NO_STORE_HEADERS, file_response
from api.app.schemas.downloads import SharedFileListOut, SharedFileOut

router = APIRouter(tags=["files"])

# A folder of pictures asks for many at once; shrink a few at a time so the worker
# threads stay free for everything else.
# 그림 폴더는 한꺼번에 여러 장을 부른다. 몇 장씩만 줄여 작업 스레드가 다른 일에 남게 한다.
_picture_slots = asyncio.Semaphore(4)


async def picture_response(path: pathlib.Path, max_px: int) -> Response:
    """A picture shrunk to max_px, or 404 when it cannot be shown.

    max_px까지 줄인 그림. 보여 줄 수 없으면 404.
    """
    if path.suffix.lower() not in THUMBNAIL_EXTENSIONS:
        raise ApiError(404, "no_thumbnail", "미리 볼 수 없는 파일입니다.")
    try:
        async with _picture_slots:
            content, media_type = await run_in_threadpool(thumbnail, path, max_px)
    except Exception as exc:  # noqa: BLE001 — any unreadable picture is just "no preview"
        raise ApiError(404, "no_thumbnail", "미리 볼 수 없는 파일입니다.") from exc
    return Response(content=content, media_type=media_type, headers=NO_STORE_HEADERS)


async def _shared_or_404(
    session: SessionDep, file_id: uuid.UUID
) -> tuple[SharedFile, pathlib.Path]:
    row = await session.get(SharedFile, file_id)
    path = await run_in_threadpool(stored_file, row.path) if row is not None else None
    if row is None or path is None:
        raise ApiError(404, "file_not_found", "파일을 찾을 수 없습니다.")
    return row, path


@router.get("/shared-files")
async def list_shared_files(current: StaffUser, session: SessionDep) -> SharedFileListOut:
    """Picked files that are still on disk, newest first.

    골라 둔 파일 중 아직 디스크에 있는 것, 최근 것부터.
    """
    rows = (
        (await session.execute(select(SharedFile).order_by(SharedFile.created_at.desc())))
        .scalars()
        .all()
    )
    files: list[SharedFileOut] = []
    for row in rows:
        path = await run_in_threadpool(stored_file, row.path)
        if path is None:
            continue
        ext = path.suffix.lower()
        files.append(
            SharedFileOut(
                id=row.id,
                name=path.name,
                note=row.note,
                ext=ext.lstrip("."),
                size=path.stat().st_size,
                has_thumbnail=ext in THUMBNAIL_EXTENSIONS,
                created_at=row.created_at,
            )
        )
    return SharedFileListOut(files=files)


@router.get("/shared-files/{file_id}/download")
async def download_shared_file(
    file_id: uuid.UUID, current: StaffUser, session: SessionDep
) -> Response:
    """Send one shared file and record who took it.

    공유 파일 하나를 보내고 누가 받았는지 기록한다.
    """
    row, path = await _shared_or_404(session, file_id)
    name = path.name
    await record_download(session, current.id, "shared", str(row.id), name)
    return file_response(path, name)


@router.get("/shared-files/{file_id}/thumbnail")
async def shared_file_thumbnail(
    file_id: uuid.UUID, current: StaffUser, session: SessionDep
) -> Response:
    """A small preview for pictures, so the right one can be picked; not a download.

    알맞은 그림을 고르도록 작은 미리 보기를 준다. 내려받기로 세지 않는다.
    """
    _, path = await _shared_or_404(session, file_id)
    return await picture_response(path, THUMBNAIL_MAX_PX)


@router.get("/shared-files/{file_id}/preview")
async def shared_file_preview(
    file_id: uuid.UUID, current: StaffUser, session: SessionDep
) -> Response:
    """The large preview of a shared picture; like the thumbnail, not a download.

    공유한 그림의 큰 미리 보기. 작은 미리 보기처럼 내려받기로 세지 않는다.
    """
    _, path = await _shared_or_404(session, file_id)
    return await picture_response(path, PREVIEW_MAX_PX)
