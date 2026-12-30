"""Conversation attachment uploads — S2.

대화 첨부 업로드 — S2.
"""

from __future__ import annotations

import hashlib
import uuid
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, File, UploadFile
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from api.app.core.config import settings
from api.app.core.deps import CurrentUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.core.roles import is_executive
from api.app.db.models import Attachment
from api.app.ingest.ocr import OcrError, read_picture
from api.app.ingest.parsers import ParserError, parse_file
from api.app.schemas.uploads import AttachmentUploadOut, UploadResponse

router = APIRouter(tags=["uploads"])

log = get_logger(__name__)

_ALLOWED_MIME = {
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg",
    "image/png",
    "text/markdown",
    "text/plain",
}
# Stored as the attachment text when a picture cannot be read.
# 사진을 읽지 못했을 때 첨부 본문으로 저장한다.
PICTURE_UNREAD = "(이 사진은 읽지 못했습니다. 사진 내용 없이 답하고, 그 사실을 알려 주세요.)"
_IMAGE_MIME = {"image/jpeg", "image/png"}
# File signatures — the browser's content type alone can be faked.
# 파일 시그니처 — 브라우저가 보낸 형식만으로는 위조할 수 있다.
_IMAGE_MAGIC = {"image/jpeg": b"\xff\xd8\xff", "image/png": b"\x89PNG\r\n\x1a\n"}


def _limits_for(role: str) -> tuple[set[str], int, int]:
    """Allowed types, max files and max bytes for one account role.

    계정 역할별 허용 형식, 최대 파일 수, 최대 크기.
    Members attach pictures only (ADR-034 amendment); executives keep the full set.
    일반 부원은 사진만 첨부한다 (ADR-034 개정). 집행부는 전체 형식 그대로.
    """
    if is_executive(role):
        return _ALLOWED_MIME, settings.upload_max_files, settings.upload_max_file_bytes
    return _IMAGE_MIME, settings.upload_member_max_files, settings.upload_member_max_file_bytes


def _mb(size_bytes: int) -> str:
    return f"{size_bytes // (1024 * 1024)}MB"


def _parse_upload_bytes(
    data: bytes, filename: str, mime_type: str, storage_path: Path
) -> tuple[str, int, Literal["parsed", "failed"], str | None]:
    """Parse uploaded bytes with the existing parser dispatch.

    기존 parser dispatch로 업로드 바이트를 파싱한다.
    """
    if mime_type in _IMAGE_MIME:
        # Read by the local vision model; a failed read still lets the chat go on and say so.
        # 로컬 모델 비전이 읽는다. 실패해도 채팅은 계속되고 못 읽었다고 말한다.
        try:
            text = read_picture(data)
        except OcrError as exc:
            log.warning("picture read failed", error=str(exc))
            return PICTURE_UNREAD, len(PICTURE_UNREAD), "parsed", str(exc)
        return text, len(text), "parsed", None

    suffix = Path(filename).suffix.lower()
    parse_path = storage_path.with_name(f"{storage_path.name}{suffix}")
    parse_path.write_bytes(data)
    try:
        parsed = parse_file(parse_path)
    except ParserError as exc:
        return "", 0, "failed", str(exc)
    finally:
        parse_path.unlink(missing_ok=True)

    return parsed.text, len(parsed.text), "parsed", None


async def _existing_parsed_text(
    session: SessionDep, sha256: str
) -> tuple[str, int, Literal["parsed"], None] | None:
    result = await session.execute(
        select(Attachment)
        .where(
            Attachment.sha256 == sha256,
            Attachment.parse_status == "parsed",
            # Skip failed or empty reads, e.g. pictures stored before they were read.
            # 실패했거나 빈 결과는 건너뛴다 (예: 판독 도입 전에 저장된 사진).
            Attachment.parse_error.is_(None),
            Attachment.parsed_chars > 0,
        )
        .limit(1)
    )
    attachment = result.scalar_one_or_none()
    if attachment is None:
        return None
    return attachment.parsed_text, attachment.parsed_chars, "parsed", None


@router.post("/uploads")
async def upload_files(
    files: Annotated[list[UploadFile], File()],
    current: CurrentUser,
    session: SessionDep,
) -> UploadResponse:
    allowed_mime, max_files, max_bytes = _limits_for(current.role)
    if len(files) > max_files:
        raise ApiError(
            400,
            "validation",
            f"파일은 한 번에 최대 {max_files}개까지 첨부할 수 있습니다.",
        )

    buffered: list[tuple[UploadFile, bytes, str, str]] = []
    for file in files:
        filename = file.filename or "upload"
        mime_type = file.content_type or ""
        if mime_type not in allowed_mime:
            message = (
                "지원하지 않는 파일 형식입니다."
                if is_executive(current.role)
                else "일반 부원은 사진(JPG·PNG)만 첨부할 수 있습니다."
            )
            raise ApiError(400, "validation", message)
        data = await file.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ApiError(400, "validation", f"파일 크기는 {_mb(max_bytes)}를 넘을 수 없습니다.")
        magic = _IMAGE_MAGIC.get(mime_type)
        if magic is not None and not data.startswith(magic):
            raise ApiError(400, "validation", "사진 파일이 올바르지 않습니다.")
        buffered.append((file, data, filename, mime_type))

    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    response_items: list[AttachmentUploadOut] = []
    parsed_cache: dict[str, tuple[str, int, Literal["parsed", "failed"], str | None]] = {}

    for _file, data, filename, mime_type in buffered:
        attachment_id = uuid.uuid4()
        storage_path = settings.upload_dir / str(attachment_id)
        sha256 = hashlib.sha256(data).hexdigest()
        storage_path.write_bytes(data)

        parsed = parsed_cache.get(sha256)
        if parsed is None:
            existing = await _existing_parsed_text(session, sha256)
            if existing is not None:
                parsed = existing
            else:
                parsed = await run_in_threadpool(
                    _parse_upload_bytes, data, filename, mime_type, storage_path
                )
            parsed_cache[sha256] = parsed

        parsed_text, parsed_chars, parse_status, parse_error = parsed
        attachment = Attachment(
            id=attachment_id,
            user_id=current.id,
            original_filename=filename,
            mime_type=mime_type,
            byte_size=len(data),
            sha256=sha256,
            storage_path=str(storage_path),
            parsed_text=parsed_text,
            parsed_chars=parsed_chars,
            parse_status=parse_status,
            parse_error=parse_error,
        )
        session.add(attachment)
        response_items.append(
            AttachmentUploadOut(
                id=attachment_id,
                name=filename,
                chars=parsed_chars,
                parse_status=parse_status,
            )
        )

    await session.commit()
    return UploadResponse(attachments=response_items)
