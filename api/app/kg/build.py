"""Rebuild the document graph from reviewed lists and the ingest manifest (ADR-031).

검토 목록과 ingest 매니페스트로 문서 그래프를 다시 만든다 (ADR-031).
No model calls. One transaction: on any error nothing is written and the previous
graph stays. Only rows with source "seed"/"code" are rewritten; model-made rows
(phase 2) are left alone.
모델 호출 없음. 한 트랜잭션: 오류가 나면 아무것도 쓰지 않고 이전 그래프가 남는다.
source가 "seed"/"code"인 행만 다시 쓰고 모델이 만든 행(2단계)은 건드리지 않는다.
"""

from __future__ import annotations

import asyncio
import uuid
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.db.models import KgEdge, KgNode
from api.app.ingest.metadata import (
    csv_key,
    csv_row_for,
    doc_id_for,
    infer_semester,
    load_csv_index,
)
from api.app.ingest.pipeline import load_manifest
from api.app.ingest.terms import Terms, get_terms
from api.app.kg import store
from api.app.kg.seeds import SeedsFile, load_seeds

log = get_logger(__name__)

# How a report says the private lists were absent (fresh checkout, nothing reviewed yet).
# 비공개 목록이 없을 때(새 체크아웃, 아직 검토 전) 보고에 쓰는 문구.
_NO_SEEDS = "missing — words and documents only"

# Rows this module owns and rewrites; "model" rows (phase 2) are never touched.
# 이 모듈이 소유하고 다시 쓰는 행. "model" 행(2단계)은 건드리지 않는다.
_OWNED = ("seed", "code")

NodeKey = tuple[str, str]


@dataclass(frozen=True)
class NodeSpec:
    kind: str
    key: str
    label: str
    source: str
    attrs: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class EdgeSpec:
    src: NodeKey
    dst: NodeKey
    kind: str
    source: str
    attrs: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class DocumentInfo:
    """One indexed file: its path under data/, doc id, file name, CSV category, semester.

    색인된 파일 하나: data/ 기준 경로, doc id, 파일명, CSV 분류, 학기.
    """

    rel_path: str
    doc_id: str
    label: str
    category: str
    semester: str | None


@dataclass(frozen=True)
class GraphPlan:
    nodes: list[NodeSpec]
    edges: list[EdgeSpec]
    missing_series_files: int


def plan_graph(terms: Terms, seeds: SeedsFile | None, documents: list[DocumentInfo]) -> GraphPlan:
    """Turn the lists and indexed documents into wanted nodes and edges — no I/O.

    목록과 색인 문서를 원하는 노드·엣지로 바꾼다 — 입출력 없음.
    """
    kinds = dict.fromkeys(sorted(terms.words()), "name")
    if seeds is not None:
        kinds.update(seeds.word_kinds())
    nodes: dict[NodeKey, NodeSpec] = {
        (kind, word): NodeSpec(kind, word, word, "seed") for word, kind in kinds.items()
    }
    for doc in documents:
        attrs: dict[str, Any] = {"category": doc.category, "semester": doc.semester}
        nodes[("document", doc.doc_id)] = NodeSpec("document", doc.doc_id, doc.label, "code", attrs)
    edges: list[EdgeSpec] = []
    missing = 0
    if seeds is not None:
        edges.extend(_other_name_edges(seeds, kinds, nodes))
        by_path = {doc.rel_path: doc for doc in documents}
        for series in seeds.series:
            nodes[("series", series.name)] = NodeSpec(
                "series", series.name, series.name, "seed", {"history": series.history}
            )
            for position, file in enumerate(series.files, start=1):
                member = by_path.get(csv_key(file))
                if member is None:
                    missing += 1
                    continue
                edges.append(
                    EdgeSpec(
                        ("document", member.doc_id),
                        ("series", series.name),
                        "in_series",
                        "seed",
                        {"position": position},
                    )
                )
    return GraphPlan(list(nodes.values()), edges, missing)


def _other_name_edges(
    seeds: SeedsFile, kinds: dict[str, str], nodes: dict[NodeKey, NodeSpec]
) -> list[EdgeSpec]:
    edges: list[EdgeSpec] = []
    for other in seeds.other_names:
        target_kind = kinds[other.of]
        # An unlisted other name (an old department name) takes the kind of its target.
        # 목록에 없는 다른 이름(옛 부서명)은 가리키는 단어의 kind를 따른다.
        word_kind = kinds.get(other.word, target_kind)
        nodes.setdefault(
            (word_kind, other.word), NodeSpec(word_kind, other.word, other.word, "seed")
        )
        attrs = {
            "relation": other.relation,
            "from": other.from_,
            "to": other.to,
            "note": other.note,
        }
        edges.append(
            EdgeSpec(
                (word_kind, other.word),
                (target_kind, other.of),
                "other_name",
                "seed",
                {key: value for key, value in attrs.items() if value is not None},
            )
        )
    return edges


@dataclass(frozen=True)
class RebuildReport:
    counts: store.GraphCounts
    seeds_found: bool
    missing_series_files: int

    def summary(self) -> str:
        """Counts only — never words or file names.

        수치만 — 단어·파일명은 넣지 않는다.
        """
        return "\n".join(
            [
                f"nodes: {dict(sorted(self.counts.nodes.items()))}",
                f"edges: {dict(sorted(self.counts.edges.items()))}",
                f"seeds file: {'found' if self.seeds_found else _NO_SEEDS}",
                f"series files not indexed: {self.missing_series_files}",
                f"suggestions waiting: {self.counts.suggested}",
            ]
        )

    def short(self) -> str:
        nodes, edges = sum(self.counts.nodes.values()), sum(self.counts.edges.values())
        return f"rebuilt ({nodes} nodes, {edges} edges)"


async def apply_plan(session: AsyncSession, plan: GraphPlan) -> store.GraphCounts:
    """Upsert wanted nodes, drop stale seed/code nodes, rewrite seed/code edges.

    원하는 노드 upsert, 사라진 seed/code 노드 삭제, seed/code 엣지 재작성.
    The caller owns the transaction, so a failure here writes nothing.
    트랜잭션은 호출부가 소유하므로 여기서 실패하면 아무것도 쓰이지 않는다.
    """
    existing = await store.load_nodes(session)
    wanted = {(spec.kind, spec.key): spec for spec in plan.nodes}
    await store.delete_edges_from(session, _OWNED)
    stale = [n.id for key, n in existing.items() if n.source in _OWNED and key not in wanted]
    await store.delete_nodes(session, stale)
    ids: dict[NodeKey, uuid.UUID] = {}
    for key, spec in wanted.items():
        node = existing.get(key)
        if node is None:
            node = KgNode(
                id=uuid.uuid4(),
                kind=spec.kind,
                key=spec.key,
                label=spec.label,
                attrs=spec.attrs,
                source=spec.source,
                status="approved",
            )
            session.add(node)
        else:
            node.label, node.attrs = spec.label, spec.attrs
            node.source, node.status = spec.source, "approved"
        ids[key] = node.id
    # Nodes must exist before edges point at them: without relationship() the unit of
    # work does not order the inserts, and Postgres enforces the foreign keys.
    # 엣지가 가리키기 전에 노드가 있어야 한다: relationship()이 없으면 작업 단위가
    # INSERT 순서를 정하지 않고, Postgres는 외래키를 검사한다.
    await session.flush()
    session.add_all(
        KgEdge(
            id=uuid.uuid4(),
            src_id=ids[edge.src],
            dst_id=ids[edge.dst],
            kind=edge.kind,
            attrs=edge.attrs,
            source=edge.source,
            status="approved",
        )
        for edge in plan.edges
    )
    await session.flush()
    return await store.counts(session)


def indexed_documents() -> list[DocumentInfo]:
    """Documents in the ingest manifest with their CSV category and semester.

    ingest 매니페스트의 문서와 CSV 분류·학기.
    """
    index = load_csv_index(settings.csv_path)
    data_dir = settings.data_dir.resolve()
    documents: list[DocumentInfo] = []
    for key in sorted(load_manifest()):
        path = Path(key)
        try:
            rel = csv_key(path.resolve().relative_to(data_dir).as_posix())
        except ValueError:
            rel = csv_key(path.as_posix())
        row = csv_row_for(index, path, settings.data_dir)
        documents.append(
            DocumentInfo(
                rel_path=rel,
                doc_id=doc_id_for(key),
                label=path.name,
                category=row.category if row else "",
                semester=infer_semester(path.name, row.semester if row else ""),
            )
        )
    return documents


def _load_plan() -> tuple[GraphPlan, bool]:
    # Bad lists raise ValueError here, before any database work.
    # 잘못된 목록은 DB 작업 전에 여기서 ValueError를 낸다.
    terms = get_terms()
    seeds = load_seeds(settings.kg_seeds_path, terms.words())
    if seeds is None:
        log.warning("graph lists missing — words and documents only")
    return plan_graph(terms, seeds, indexed_documents()), seeds is not None


async def rebuild(session: AsyncSession) -> RebuildReport:
    """Rebuild the graph in one transaction.

    한 트랜잭션으로 그래프를 다시 만든다.
    """
    plan, seeds_found = _load_plan()
    async with session.begin():
        counts = await apply_plan(session, plan)
    return RebuildReport(counts, seeds_found, plan.missing_series_files)


def rebuild_sync() -> RebuildReport:
    """Rebuild from sync code (ingest, document delete) on a private engine.

    동기 코드(ingest·문서 삭제)에서 전용 엔진으로 다시 만든다.
    The app's pooled engine belongs to the server event loop; a new loop needs its own.
    앱의 풀 엔진은 서버 이벤트 루프 소속이라, 새 루프에는 전용 엔진이 필요하다.
    """

    async def run() -> RebuildReport:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        try:
            factory = async_sessionmaker(engine, expire_on_commit=False)
            async with factory() as session:
                return await rebuild(session)
        finally:
            await engine.dispose()

    return asyncio.run(run())


def refresh_after_change() -> str:
    """Rebuild after an ingest run or a document delete; never raises.

    ingest 실행이나 문서 삭제 뒤 다시 만든다. 예외를 내지 않는다.
    On failure the previous graph stays until the next `dajung graph load`.
    실패하면 다음 `dajung graph load`까지 이전 그래프가 남는다.
    """
    if not settings.kg_enabled:
        return "skipped (kg disabled)"
    try:
        return rebuild_sync().short()
    except Exception as exc:
        log.warning("graph rebuild failed, previous graph kept", error=type(exc).__name__)
        return f"failed ({type(exc).__name__}) — previous graph kept"


def preview() -> str:
    """What a load would write — validates the lists, reads no database.

    적재하면 쓰일 내용 — 목록을 검증하고 DB는 읽지 않는다.
    """
    plan, seeds_found = _load_plan()
    nodes = dict(sorted(Counter(spec.kind for spec in plan.nodes).items()))
    edges = dict(sorted(Counter(spec.kind for spec in plan.edges).items()))
    return "\n".join(
        [
            f"planned nodes: {nodes}",
            f"planned edges: {edges}",
            f"seeds file: {'found' if seeds_found else _NO_SEEDS}",
            f"series files not indexed: {plan.missing_series_files}",
        ]
    )
