"""One document's indexed text for the 자료 preview panel (2026-12-13).

자료 미리 보기 창에 쓰는 문서 하나의 색인 글 (2026-12-13).
Read with the same permission filter as search, then re-checked per chunk, so a
restricted file shows text only to people chat would show it to. The panel sends
indexed text and the ingest description; the original file goes out only through the
집행부 download, which asks this module the same question (load_access, ADR-042).
검색과 같은 권한 필터로 읽고 청크마다 다시 확인한다. 제한 자료의 글은 채팅이
보여 줄 사람에게만 보인다. 창은 색인된 글과 ingest 때 만든 설명을 보내고, 원본
파일은 같은 질문(load_access)을 거치는 집행부 내려받기로만 나간다 (ADR-042).
"""

from __future__ import annotations

from typing import Any

from qdrant_client.models import FieldCondition, Filter, MatchValue

from api.app.core.config import settings
from api.app.core.roles import MEMBER
from api.app.rag.access import may_see
from api.app.rag.qdrant_store import build_permission_filter, get_client

_PAGE = 256
# A safety cap on what one panel returns; real documents stay far below it.
# 창 하나가 받는 양의 안전 상한. 실제 문서는 훨씬 적다.
MAX_CHUNKS = 400

_META_FIELDS = ["source_file", "doc_type", "semester", "restricted", "curated"]
_CHUNK_FIELDS = [
    *_META_FIELDS,
    "doc_id",
    "allowed_users",
    "allowed_roles",
    "chunk_index",
    "locator",
    "text",
    "context_header",
]
# What the download check needs: access fields only, no text.
# 내려받기 확인에 필요한 것: 접근 필드만, 본문은 없다.
_ACCESS_FIELDS = [*_META_FIELDS, "doc_id", "allowed_users", "allowed_roles"]


def _meta(doc_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "doc_id": doc_id,
        "source_file": str(payload.get("source_file", "")),
        "doc_type": str(payload.get("doc_type", "misc")),
        "semester": payload.get("semester"),
        "restricted": bool(payload.get("restricted", False)),
        "curated": bool(payload.get("curated", False)),
    }


def _visible(payload: dict[str, Any], user: dict[str, str]) -> bool:
    # Second check after the store's filter, same rule as the permission node.
    # 저장소 필터 다음 두 번째 확인. 권한 노드와 같은 규칙.
    if user.get("role") == MEMBER:
        return False
    return may_see(payload, user)


def load_access(doc_id: str, user: dict[str, str]) -> dict[str, Any] | None:
    """Name and curated flag of a document this user may read, else None (ADR-042).

    이 사용자가 읽을 수 있는 문서의 이름과 정리 노트 여부. 못 읽으면 None (ADR-042).
    The download uses it: same store filter and second check as the preview, so a
    file is downloadable exactly when its preview would not be locked. All chunks of
    a document carry the same access fields, so one chunk decides.
    내려받기가 쓴다: 미리 보기와 같은 저장소 필터와 두 번째 확인이라, 미리 보기가
    잠기지 않는 파일만 받을 수 있다. 한 문서의 청크는 접근 필드가 같아 하나로 정한다.
    """
    client = get_client()
    if not client.collection_exists(settings.collection):
        return None
    same_doc = FieldCondition(key="doc_id", match=MatchValue(value=doc_id))
    permission = build_permission_filter(user)
    must: list[Any] = [same_doc] if permission is None else [same_doc, permission]
    points, _ = client.scroll(
        collection_name=settings.collection,
        scroll_filter=Filter(must=must),
        limit=1,
        with_payload=_ACCESS_FIELDS,
        with_vectors=False,
    )
    if not points:
        return None
    payload = points[0].payload or {}
    if payload.get("doc_id") != doc_id or not _visible(payload, user):
        return None
    return {
        "source_file": str(payload.get("source_file", "")),
        "curated": bool(payload.get("curated", False)),
    }


def load_preview(doc_id: str, user: dict[str, str]) -> dict[str, Any] | None:
    """The document's description and chunks for this user, or None if it is unknown.

    이 사용자에게 보일 문서 설명과 청크. 없는 문서면 None.
    A document the user may not read comes back locked: name and kind only, no
    description (it is written from the content) and no text.
    읽을 수 없는 문서는 잠긴 채로 온다: 이름·종류만, 설명(내용으로 쓴 글)과 본문은 없다.
    """
    client = get_client()
    if not client.collection_exists(settings.collection):
        return None
    same_doc = FieldCondition(key="doc_id", match=MatchValue(value=doc_id))
    permission = build_permission_filter(user)
    must: list[Any] = [same_doc] if permission is None else [same_doc, permission]

    chunks: list[dict[str, Any]] = []
    offset = None
    while len(chunks) < MAX_CHUNKS:
        points, offset = client.scroll(
            collection_name=settings.collection,
            scroll_filter=Filter(must=must),
            limit=_PAGE,
            offset=offset,
            with_payload=_CHUNK_FIELDS,
            with_vectors=False,
        )
        chunks.extend(p.payload or {} for p in points)
        if offset is None:
            break
    chunks = [c for c in chunks if c.get("doc_id") == doc_id and _visible(c, user)]

    if chunks:
        chunks.sort(key=lambda c: int(c.get("chunk_index", 0)))
        chunks = chunks[:MAX_CHUNKS]
        description = str(chunks[0].get("context_header") or "").strip() or None
        return {
            **_meta(doc_id, chunks[0]),
            "locked": False,
            "description": description,
            "chunks": [
                {
                    "index": int(c.get("chunk_index", 0)),
                    "locator": c.get("locator") or None,
                    "text": str(c.get("text", "")),
                }
                for c in chunks
            ],
        }

    # Nothing readable: tell "locked" from "unknown" with metadata fields only.
    # 읽을 게 없다: 메타데이터 필드만으로 '잠김'과 '없음'을 가른다.
    head, _ = client.scroll(
        collection_name=settings.collection,
        scroll_filter=Filter(must=[same_doc]),
        limit=1,
        with_payload=_META_FIELDS,
        with_vectors=False,
    )
    if not head:
        return None
    return {
        **_meta(doc_id, head[0].payload or {}),
        "locked": True,
        "description": None,
        "chunks": [],
    }
