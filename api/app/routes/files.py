"""Indexed-file listing from Qdrant payloads (serving-plan §1).

Qdrant payload에서 인덱싱 파일 목록 (serving-plan §1).
No separate file registry — the vector store is the source of truth.
별도 파일 대장 없음 — 벡터 스토어가 진실 소스다.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Path
from starlette.concurrency import run_in_threadpool

from api.app.core.config import settings
from api.app.core.deps import StaffUser
from api.app.core.errors import ApiError
from api.app.rag.access import may_see
from api.app.rag.file_preview import load_preview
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
    return FilePreviewResponse(**preview)
