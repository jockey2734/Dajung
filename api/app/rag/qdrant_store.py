"""Qdrant access layer (Dajung.md §8.8 + §8.10).

Qdrant 접근 계층 (Dajung.md §8.8 + §8.10).
Permission filter, collection lifecycle, upsert, hybrid search, stats.
권한 필터, 컬렉션 생성, 업서트, 하이브리드 검색, 통계.
"""

from __future__ import annotations

import uuid
from functools import lru_cache
from typing import Any, NamedTuple

from qdrant_client import QdrantClient
from qdrant_client.models import (
    Condition,
    Distance,
    FieldCondition,
    Filter,
    Fusion,
    FusionQuery,
    IsEmptyCondition,
    MatchAny,
    MatchValue,
    Modifier,
    PayloadField,
    PayloadSchemaType,
    PointStruct,
    Prefetch,
    Record,
    ScoredPoint,
    SparseVector,
    SparseVectorParams,
    VectorParams,
)

from api.app.core.config import settings
from api.app.core.roles import MEMBER, OWNER
from api.app.rag.member_scope import member_filter

_UPSERT_BATCH = 64

# Payload fields that get an index for filtering (Dajung.md §8.8).
# 필터링용 인덱스를 만드는 payload 필드 (Dajung.md §8.8).
_PAYLOAD_INDEXES: dict[str, PayloadSchemaType] = {
    "doc_type": PayloadSchemaType.KEYWORD,
    "semester": PayloadSchemaType.KEYWORD,
    "restricted": PayloadSchemaType.BOOL,
    "category": PayloadSchemaType.KEYWORD,
    "doc_id": PayloadSchemaType.KEYWORD,
    "allowed_roles": PayloadSchemaType.KEYWORD,
}


@lru_cache(maxsize=1)
def get_client() -> QdrantClient:
    """Return the process-wide Qdrant client.

    프로세스 전역 Qdrant 클라이언트를 돌려준다.
    """
    return QdrantClient(
        url=settings.qdrant_url,
        api_key=settings.qdrant_api_key or None,
        check_compatibility=False,
    )


def build_permission_filter(user: dict[str, str]) -> Filter | None:
    """Build the retrieval-stage permission filter for a user.

    사용자에 대한 검색 단계 권한 필터를 만든다.

    Rules (CLAUDE.md §5.2 — cut at retrieval, before the LLM sees anything):
    - owner: no filter at all — full visibility, including restricted docs.
    - member: curated tea/coffee/equipment/club-basics notes only (ADR-034, rag/member_scope).
    - everyone else: a chunk is visible iff it is not restricted OR the
      user id is explicitly whitelisted in allowed_users OR the user's role is in
      allowed_roles (rosters are president-only, ADR-037).
    규칙 (CLAUDE.md §5.2 — LLM에 닿기 전 검색 단계에서 차단):
    - owner: 필터 없음 — restricted 포함 전부 열람.
    - member: 차·커피·도구·동아리 기본 정보 노트만 (ADR-034 개정, rag/member_scope).
    - 그 외: restricted가 아니거나 allowed_users에 명시됐거나 역할이 allowed_roles에
      있는 청크만 보인다 (재등록 명단은 회장만, ADR-037).
    """
    if user.get("role") == MEMBER:
        return member_filter()
    if user.get("role") == OWNER:
        # Owner bypass — omitting this breaks test_owner_can_access_restricted.
        # owner 우회 — 빠뜨리면 test_owner_can_access_restricted가 깨진다.
        return None
    should: list[Condition] = [
        FieldCondition(key="restricted", match=MatchValue(value=False)),
        FieldCondition(key="allowed_users", match=MatchAny(any=[user["id"]])),
    ]
    # A missing role adds no way in: fail closed (test_missing_role_treated_as_non_owner).
    # 역할이 없으면 길을 더하지 않는다: 닫는 쪽으로 실패.
    role = user.get("role")
    if role:
        should.append(FieldCondition(key="allowed_roles", match=MatchAny(any=[role])))
    return Filter(should=should)


def ensure_collection() -> None:
    """Create the hybrid collection and payload indexes if missing.

    하이브리드 컬렉션·payload 인덱스가 없으면 만든다.
    """
    client = get_client()
    if not client.collection_exists(settings.collection):
        client.create_collection(
            collection_name=settings.collection,
            vectors_config={"dense": VectorParams(size=1024, distance=Distance.COSINE)},
            sparse_vectors_config={"sparse": SparseVectorParams(modifier=Modifier.IDF)},
        )
        for field, schema in _PAYLOAD_INDEXES.items():
            client.create_payload_index(
                collection_name=settings.collection, field_name=field, field_schema=schema
            )


def delete_doc(doc_id: str) -> None:
    """Remove every chunk of a document before re-upserting.

    재업서트 전에 문서의 모든 청크를 지운다.
    """
    get_client().delete(
        collection_name=settings.collection,
        points_selector=Filter(must=[FieldCondition(key="doc_id", match=MatchValue(value=doc_id))]),
    )


def mark_curated(doc_ids: list[str]) -> None:
    """Set payload curated=true on every chunk of these documents (no re-embedding).

    이 문서들의 모든 청크에 payload curated=true를 단다 (재임베딩 없음).
    """
    if not doc_ids:
        return
    get_client().set_payload(
        collection_name=settings.collection,
        payload={"curated": True},
        points=Filter(must=[FieldCondition(key="doc_id", match=MatchAny(any=doc_ids))]),
    )


class OverviewTarget(NamedTuple):
    """A document with no overview yet, with what overview_for_document needs.

    아직 요약이 없는 문서와, overview_for_document에 넘길 값.
    """

    doc_id: str
    source_file: str
    category: str
    semester: str | None
    headers: list[str]


def docs_missing_overview() -> tuple[list[OverviewTarget], int]:
    """Documents with no doc_overview on any chunk, and how many documents there are.

    어느 청크에도 doc_overview가 없는 문서들과 전체 문서 수.
    Reads chunk headers in chunk order, never the text (운하 2027-01-01).
    청크 헤더만 청크 순서대로 읽고 본문은 읽지 않는다 (운하 2027-01-01).
    """
    by_doc: dict[str, list[dict[str, Any]]] = {}
    offset = None
    while True:
        points, offset = get_client().scroll(
            collection_name=settings.collection,
            limit=256,
            offset=offset,
            with_payload=[
                "doc_id",
                "source_file",
                "category",
                "semester",
                "chunk_index",
                "context_header",
                "doc_overview",
            ],
            with_vectors=False,
        )
        for point in points:
            payload = point.payload or {}
            by_doc.setdefault(str(payload.get("doc_id", "")), []).append(payload)
        if offset is None:
            break

    targets: list[OverviewTarget] = []
    for doc_id, chunks in by_doc.items():
        if any(str(chunk.get("doc_overview") or "").strip() for chunk in chunks):
            continue
        chunks.sort(key=lambda chunk: int(chunk.get("chunk_index", 0)))
        first = chunks[0]
        semester = first.get("semester")
        targets.append(
            OverviewTarget(
                doc_id=doc_id,
                source_file=str(first.get("source_file", "")),
                category=str(first.get("category") or ""),
                semester=str(semester) if semester else None,
                headers=[str(chunk.get("context_header") or "") for chunk in chunks],
            )
        )
    targets.sort(key=lambda target: target.source_file)
    return targets, len(by_doc)


def set_doc_overview(doc_id: str, overview: str) -> None:
    """Store the overview on the chunks of one document that have none (no re-embedding).

    한 문서의 청크 중 요약이 없는 것에 요약을 저장한다 (재임베딩 없음).
    A document re-indexed since the scan already carries a fresh overview; the blank-only
    condition leaves it alone.
    훑은 뒤에 다시 색인된 문서는 이미 새 요약을 갖고 있다. 빈 것만 고르는 조건이라 그런
    문서는 건드리지 않는다.
    """
    blank = Filter(
        should=[
            IsEmptyCondition(is_empty=PayloadField(key="doc_overview")),
            FieldCondition(key="doc_overview", match=MatchValue(value="")),
        ]
    )
    get_client().set_payload(
        collection_name=settings.collection,
        payload={"doc_overview": overview},
        points=Filter(must=[FieldCondition(key="doc_id", match=MatchValue(value=doc_id)), blank]),
    )


def doc_ids_with_pii() -> set[str]:
    """Doc ids whose indexed text still holds a 학번, phone or account number.

    색인된 글에 학번·전화번호·계좌번호가 아직 남은 문서 id.
    Reads only chunk text and doc_id; the numbers themselves never leave this function.
    청크 글과 doc_id만 읽고, 번호 자체는 이 함수 밖으로 나가지 않는다.
    """
    from api.app.core.pii import mask_numbers

    found: set[str] = set()
    offset = None
    while True:
        points, offset = get_client().scroll(
            collection_name=settings.collection,
            limit=256,
            offset=offset,
            with_payload=["doc_id", "text"],
            with_vectors=False,
        )
        for point in points:
            payload = point.payload or {}
            _, counts = mask_numbers(str(payload.get("text", "")))
            if counts.student_ids or counts.phones or counts.accounts:
                found.add(str(payload.get("doc_id", "")))
        if offset is None:
            return found


def doc_ids_with_broken_tables() -> set[str]:
    """Doc ids whose indexed text shows table marks instead of a table (운하 2027-01-01).

    색인된 글이 표 대신 표 기호를 보여 주는 문서 id (운하 2027-01-01).
    Reads only chunk text and doc_id.
    청크 글과 doc_id만 읽는다.
    """
    from api.app.ingest.tables import has_broken_table

    found: set[str] = set()
    offset = None
    while True:
        points, offset = get_client().scroll(
            collection_name=settings.collection,
            limit=256,
            offset=offset,
            with_payload=["doc_id", "text"],
            with_vectors=False,
        )
        for point in points:
            payload = point.payload or {}
            if has_broken_table(str(payload.get("text", ""))):
                found.add(str(payload.get("doc_id", "")))
        if offset is None:
            return found


def restrict_category(category: str, roles: list[str]) -> None:
    """Mark every non-curated chunk of one category restricted to these roles.

    한 카테고리의 정리 노트가 아닌 청크를 모두 이 역할에만 열리도록 표시한다.
    No re-embedding; used to apply a new access rule to already-indexed files.
    재임베딩 없음. 이미 색인된 파일에 새 접근 규칙을 입힐 때 쓴다.
    Minutes confirmed on the 회의록 page stay open to all 집행부 (ADR-048).
    회의록 페이지에서 확정한 회의록은 집행부 모두에게 열린 채로 둔다 (ADR-048).
    """
    get_client().set_payload(
        collection_name=settings.collection,
        payload={"restricted": True, "allowed_roles": roles},
        points=Filter(
            must=[
                FieldCondition(key="category", match=MatchValue(value=category)),
                IsEmptyCondition(is_empty=PayloadField(key="minutes_id")),
            ],
            must_not=[FieldCondition(key="curated", match=MatchValue(value=True))],
        ),
    )


def upsert_chunks(
    payloads: list[dict[str, Any]],
    dense_vectors: list[list[float]],
    sparse_vectors: list[dict[int, float]],
) -> int:
    """Upsert chunk points in batches; returns point count.

    청크 포인트를 배치 업서트한다. 포인트 수를 반환.
    """
    assert len(payloads) == len(dense_vectors) == len(sparse_vectors)
    client = get_client()
    points = [
        PointStruct(
            id=str(uuid.uuid4()),
            vector={
                "dense": dense,
                "sparse": SparseVector(indices=list(sparse.keys()), values=list(sparse.values())),
            },
            payload=payload,
        )
        for payload, dense, sparse in zip(payloads, dense_vectors, sparse_vectors, strict=True)
    ]
    for start in range(0, len(points), _UPSERT_BATCH):
        client.upsert(
            collection_name=settings.collection, points=points[start : start + _UPSERT_BATCH]
        )
    return len(points)


def hybrid_search(
    dense_vec: list[float],
    sparse_vec: dict[int, float],
    flt: Filter | None,
    limit: int,
) -> list[ScoredPoint]:
    """Dense + sparse prefetch fused with RRF (Dajung.md §8.10).

    dense + sparse prefetch를 RRF로 융합한다 (Dajung.md §8.10).
    """
    sparse = SparseVector(indices=list(sparse_vec.keys()), values=list(sparse_vec.values()))
    return (
        get_client()
        .query_points(
            collection_name=settings.collection,
            prefetch=[
                Prefetch(query=dense_vec, using="dense", limit=limit, filter=flt),
                Prefetch(query=sparse, using="sparse", limit=limit, filter=flt),
            ],
            query=FusionQuery(fusion=Fusion.RRF),
            limit=limit,
            with_payload=True,
        )
        .points
    )


def scroll_points(flt: Filter | None, limit: int) -> list[Record]:
    """Up to `limit` points matching the filter, with payloads, in no particular order.

    필터에 맞는 포인트를 payload와 함께 최대 `limit`개, 순서 없이 가져온다.
    """
    points, _ = get_client().scroll(
        collection_name=settings.collection,
        scroll_filter=flt,
        limit=limit,
        with_payload=True,
        with_vectors=False,
    )
    return points


def collection_stats() -> str:
    """Human-readable collection stats for `dajung stats`.

    `dajung stats`용 사람이 읽는 컬렉션 통계.
    """
    client = get_client()
    if not client.collection_exists(settings.collection):
        return f"컬렉션 '{settings.collection}' 없음 — 먼저 `dajung ingest`를 실행하세요."
    total = client.count(collection_name=settings.collection).count
    lines = [f"collection: {settings.collection}", f"chunks: {total}"]
    facet = client.facet(collection_name=settings.collection, key="doc_type")
    for hit in facet.hits:
        lines.append(f"  {hit.value}: {hit.count}")
    return "\n".join(lines)
