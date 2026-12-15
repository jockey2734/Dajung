"""Knowledge-document administration routes.

지식 문서 관리 라우트.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Form, UploadFile
from starlette.concurrency import run_in_threadpool

from api.app.core.config import settings
from api.app.core.deps import AdminUser, StaffUser
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.db.models import User
from api.app.documents import (
    DocumentConflictError,
    DocumentInfrastructureError,
    DocumentNotFoundError,
    DocumentValidationError,
    available_document_folders,
    delete_document,
    ingest_document,
    store_document,
)
from api.app.ingest.metadata import curated_dir
from api.app.schemas.admin_docs import DocumentUploadOut

log = get_logger(__name__)

router = APIRouter(prefix="/admin/docs", tags=["admin"])


def _format_file_size_limit(size_bytes: int) -> str:
    megabyte = 1024 * 1024
    kilobyte = 1024
    if size_bytes % megabyte == 0:
        return f"{size_bytes // megabyte}MB"
    if size_bytes % kilobyte == 0:
        return f"{size_bytes // kilobyte}KB"
    return f"{size_bytes}바이트"


def _folders_for(user: User) -> set[str]:
    """Upload folders this account may use.

    이 계정이 쓸 수 있는 업로드 폴더.
    Staff may add library files but not curated notes — those go through the
    notes editor with version history (ADR-034, ADR-036). Only the owner uploads
    into the curated folder, so no upload can add a note that competes with the
    research notes (ADR-036 amendment 2026-12-16).
    집행부는 자료를 올릴 수 있지만 큐레이션 노트는 안 된다 — 노트는 판 기록이
    남는 노트 편집기로만 바꾼다 (ADR-034, ADR-036). 큐레이션 폴더 업로드는 owner만
    해서, 업로드로 연구 노트와 겨루는 노트가 생기지 않게 한다 (ADR-036 개정 2026-12-16).
    """
    folders = available_document_folders()
    if user.role == "owner":
        return folders
    return folders - {curated_dir().name}


@router.post("", status_code=202)
async def upload_document(
    background_tasks: BackgroundTasks,
    folder: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    current: StaffUser,
) -> DocumentUploadOut:
    filename = file.filename or ""
    if folder in available_document_folders() and folder not in _folders_for(current):
        raise ApiError(403, "admin_required", "이 폴더에는 관리자만 올릴 수 있습니다.")
    data = await file.read(settings.upload_max_file_bytes + 1)
    if len(data) > settings.upload_max_file_bytes:
        limit = _format_file_size_limit(settings.upload_max_file_bytes)
        raise ApiError(400, "validation", f"파일 크기는 {limit}를 넘을 수 없습니다.")
    try:
        target = await run_in_threadpool(store_document, folder, filename, data)
    except DocumentValidationError as exc:
        raise ApiError(400, "validation", str(exc)) from exc
    except DocumentConflictError as exc:
        raise ApiError(409, "document_conflict", "같은 이름의 문서가 이미 있습니다.") from exc
    # Staff cannot delete, so record who added each file for the admins.
    # 집행부는 지울 수 없으니 누가 올렸는지 관리자를 위해 남긴다.
    log.info("document uploaded", folder=folder, file=filename, by=str(current.id))
    background_tasks.add_task(ingest_document, target)
    return DocumentUploadOut(folder=folder, filename=filename)


@router.get("/folders")
async def list_document_folders(current: StaffUser) -> list[str]:
    """List the upload destinations this account may use, in stable order.

    이 계정이 쓸 수 있는 업로드 대상 폴더를 일정한 순서로 반환한다.
    """
    return sorted(_folders_for(current))


@router.delete("/{doc_id}", status_code=204)
async def remove_document(doc_id: uuid.UUID, current: AdminUser) -> None:
    try:
        await run_in_threadpool(delete_document, str(doc_id))
    except DocumentNotFoundError as exc:
        raise ApiError(404, "document_not_found", "문서를 찾을 수 없습니다.") from exc
    except DocumentInfrastructureError as exc:
        raise ApiError(503, "qdrant_down", "검색 시스템에서 문서를 제거할 수 없습니다.") from exc
