"""Indexed-file listing from Qdrant payloads (serving-plan §1).

Qdrant payload에서 인덱싱 파일 목록 (serving-plan §1).
No separate file registry — the vector store is the source of truth.
별도 파일 대장 없음 — 벡터 스토어가 진실 소스다.
"""

from __future__ import annotations

import mimetypes
import pathlib
from typing import Annotated, Any

from fastapi import APIRouter, Path
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from api.app.core.config import settings
from api.app.core.deps import SessionDep, StaffUser
from api.app.core.errors import ApiError
from api.app.documents import DocumentNotFoundError, document_source
from api.app.downloads import is_closed, record_download
from api.app.minutes.final import word_behind
from api.app.rag.access import may_see
from api.app.rag.file_preview import load_access, load_preview
from api.app.schemas.chat import FileEntry, FileListResponse, FilePreviewResponse

router = APIRouter(tags=["files"])

_PAGE = 256
_FIELDS = [
    "doc_id",
    "source_file",
    "doc_type",
    "semester",
    "restricted",
    "allowed_users",
    "allowed_roles",
    "total_chunks",
    "curated",
    "minutes_id",
]
# Access fields decide who sees a row; they are not sent to the browser.
# 접근 필드는 누가 행을 볼지 정할 뿐 브라우저로 보내지 않는다.
_ACCESS_KEYS = ("allowed_users", "allowed_roles")


def _scan_files() -> list[dict[str, Any]]:
    """Scroll all chunk payloads and aggregate one entry per document.

    청크 payload를 전부 스크롤해 문서당 한 항목으로 집계한다.
    """
    from api.app.rag.qdrant_store import get_client

    client = get_client()
    if not client.collection_exists(settings.collection):
        return []
    docs: dict[str, dict[str, Any]] = {}
    offset = None
    while True:
        points, offset = client.scroll(
            collection_name=settings.collection,
            limit=_PAGE,
            offset=offset,
            with_payload=_FIELDS,
            with_vectors=False,
        )
        for p in points:
            payload = p.payload or {}
            doc_id = str(payload.get("doc_id", ""))
            if not doc_id:
                continue
            entry = docs.setdefault(
                doc_id,
                {
                    "doc_id": doc_id,
                    "source_file": str(payload.get("source_file", "")),
                    "doc_type": str(payload.get("doc_type", "misc")),
                    "semester": payload.get("semester"),
                    "restricted": bool(payload.get("restricted", False)),
                    # Curated notes get a 정리 badge and an edit link (ADR-036).
                    # 정리 노트는 정리 배지와 편집 링크를 받는다 (ADR-036).
                    "curated": bool(payload.get("curated", False)),
                    # Confirmed minutes open on their own page (ADR-048).
                    # 확정한 회의록은 제 페이지에서 열린다 (ADR-048).
                    "minutes_id": payload.get("minutes_id"),
                    "allowed_users": list(payload.get("allowed_users") or []),
                    "allowed_roles": list(payload.get("allowed_roles") or []),
                    "chunk_count": 0,
                },
            )
            entry["chunk_count"] += 1
        if offset is None:
            break
    return sorted(docs.values(), key=lambda d: str(d["source_file"]))


@router.get("/files")
async def list_files(current: StaffUser) -> FileListResponse:
    try:
        # Sync qdrant client — keep the event loop free.
        # 동기 qdrant 클라이언트 — 이벤트 루프를 막지 않는다.
        entries = await run_in_threadpool(_scan_files)
    except Exception as exc:
        raise ApiError(503, "qdrant_down", "검색 시스템에 연결할 수 없습니다.") from exc
    # The list follows the chat rule: a file you can't search isn't listed (ADR-038).
    # 목록도 채팅 규칙을 따른다: 검색할 수 없는 파일은 목록에도 없다 (ADR-038).
    user = {"id": str(current.id), "email": current.email, "role": current.role}
    visible = [e for e in entries if may_see(e, user)]
    return FileListResponse(
        files=[FileEntry(**{k: v for k, v in e.items() if k not in _ACCESS_KEYS}) for e in visible]
    )


@router.get("/files/{doc_id}")
async def preview_file(
    doc_id: Annotated[str, Path(min_length=1, max_length=128)], current: StaffUser
) -> FilePreviewResponse:
    """One file's ingest description and indexed text, behind the chat permission rule.

    파일 하나의 ingest 설명과 색인된 글. 채팅과 같은 권한 규칙을 거친다.
    """
    user = {"id": str(current.id), "email": current.email, "role": current.role}
    try:
        preview = await run_in_threadpool(load_preview, doc_id, user)
    except Exception as exc:
        raise ApiError(503, "qdrant_down", "검색 시스템에 연결할 수 없습니다.") from exc
    if preview is None:
        raise ApiError(404, "file_not_found", "자료를 찾을 수 없습니다.")
    # Offer the original only where the download would succeed (ADR-042).
    # 내려받기가 될 때만 원본을 내놓는다 (ADR-042).
    if not preview["locked"] and not preview["curated"]:
        size = await run_in_threadpool(_original_size, doc_id)
        preview = {**preview, "downloadable": size is not None, "file_size": size}
    return FilePreviewResponse(**preview)


def _original(doc_id: str) -> pathlib.Path:
    """The original behind doc_id; one in a closed folder counts as missing.

    doc_id의 원본 파일. 닫힌 폴더 안에 있으면 없는 것으로 친다.
    Ingest never indexes those folders (ADR-013); this is the second lock.
    ingest는 그 폴더를 색인하지 않는다 (ADR-013). 이것은 두 번째 잠금이다.
    """
    path = document_source(doc_id)
    # Of confirmed minutes people get the Word file, not the copy search reads.
    # 확정한 회의록은 검색이 읽는 사본이 아니라 Word 파일을 받는다.
    word = word_behind(path)
    if word is not None:
        return word
    if is_closed(path):
        raise DocumentNotFoundError(doc_id)
    return path


def _original_size(doc_id: str) -> int | None:
    try:
        return _original(doc_id).stat().st_size
    except (DocumentNotFoundError, OSError):
        return None


# Downloads must not sit in shared caches, and the browser must not guess a type.
# 내려받은 파일은 공용 캐시에 남지 않고, 브라우저가 형식을 짐작하지 않게 한다.
NO_STORE_HEADERS = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


def file_response(path: pathlib.Path, name: str) -> FileResponse:
    """The file as an attachment; the Korean name goes out as RFC 5987 filename*.

    파일을 첨부로 보낸다. 한글 이름은 RFC 5987 filename*으로 나간다.
    """
    media_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
    return FileResponse(path, filename=name, media_type=media_type, headers=NO_STORE_HEADERS)


@router.get("/files/{doc_id}/download")
async def download_file(
    doc_id: Annotated[str, Path(min_length=1, max_length=128)],
    current: StaffUser,
    session: SessionDep,
) -> FileResponse:
    """Send the original of an indexed document to 집행부 and up (ADR-042, 운하 2026-12-25).

    색인된 문서의 원본을 집행부 이상에게 보낸다 (ADR-042, 운하 2026-12-25).
    Same rule as the preview: a file whose preview would be locked is 404 here, so
    nobody learns that it exists. Files with masked numbers are not held back:
    "Staffs are insider, not outsider." Every download is recorded first.
    미리 보기와 같은 규칙: 미리 보기가 잠길 파일은 여기서 404라 있다는 것도 알 수
    없다. 번호를 가린 파일도 막지 않는다: "Staffs are insider, not outsider."
    내려받을 때마다 먼저 기록한다.
    """
    user = {"id": str(current.id), "email": current.email, "role": current.role}
    try:
        access = await run_in_threadpool(load_access, doc_id, user)
    except Exception as exc:
        raise ApiError(503, "qdrant_down", "검색 시스템에 연결할 수 없습니다.") from exc
    if access is None:
        raise ApiError(404, "file_not_found", "자료를 찾을 수 없습니다.")
    if access["curated"]:
        raise ApiError(404, "file_not_downloadable", "정리 노트는 앱에서 읽습니다.")
    try:
        path = await run_in_threadpool(_original, doc_id)
    except DocumentNotFoundError as exc:
        raise ApiError(404, "file_missing", "서버에서 원본 파일을 찾을 수 없습니다.") from exc
    name = path.name
    if path.name == "final.docx":
        name = f"{pathlib.PurePath(access['source_file']).stem}.docx"
    await record_download(session, current.id, "document", doc_id, name)
    return file_response(path, name)
