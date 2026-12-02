"""Rebuild the document graph from reviewed lists and the ingest manifest (ADR-031).

검토 목록과 ingest 매니페스트로 문서 그래프를 다시 만든다 (ADR-031).
No model calls. One transaction: on any error nothing is written and the previous
graph stays. Only rows with source "seed"/"code" are rewritten; model-made rows
(phase 2) are left alone.
모델 호출 없음. 한 트랜잭션: 오류가 나면 아무것도 쓰지 않고 이전 그래프가 남는다.
source가 "seed"/"code"인 행만 다시 쓰고 모델이 만든 행(2단계)은 건드리지 않는다.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from api.app.ingest.metadata import csv_key
from api.app.ingest.terms import Terms
from api.app.kg.seeds import SeedsFile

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
