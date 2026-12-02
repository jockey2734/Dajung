"""Document-graph planning, writing and rebuilding. Made-up words, in-memory SQLite.

문서 그래프 계획·쓰기·재구성. 지어낸 단어, 인메모리 SQLite.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

from api.app.ingest.terms import parse_terms
from api.app.kg.build import DocumentInfo, EdgeSpec, GraphPlan, NodeSpec, plan_graph
from api.app.kg.seeds import parse_seeds

_TERMS = parse_terms({"unify": {"예시공간": ["예공"]}, "keep": ["가상부", "예시행사"]})
_SEEDS = parse_seeds(
    {
        "roles": ["가상부", "예시단"],
        "events": ["예시행사"],
        "other_names": [
            {"word": "옛가상부", "of": "가상부", "relation": "former", "from": "2098-1"},
            {"word": "예시단", "of": "가상부", "relation": "parallel", "note": "같이 쓰인다."},
        ],
        "series": [
            {
                "name": "예시규칙",
                "history": True,
                "files": ["규칙/2098.pdf", "./규칙/2099.pdf", "규칙/없음.pdf"],
            }
        ],
    },
    known_words=_TERMS.words(),
)
_DOCS = [
    DocumentInfo("규칙/2098.pdf", "doc-a", "2098.pdf", "운영/회칙", "2098-1"),
    DocumentInfo("규칙/2099.pdf", "doc-b", "2099.pdf", "운영/회칙", None),
    DocumentInfo("기타/메모.md", "doc-c", "메모.md", "", None),
]


def _kinds(plan: GraphPlan) -> dict[str, str]:
    return {node.key: node.kind for node in plan.nodes if node.kind != "document"}


# --- plan_graph (pure) ---


def test_term_words_are_names_and_seed_kinds_win() -> None:
    kinds = _kinds(plan_graph(_TERMS, _SEEDS, []))
    assert kinds["예시공간"] == "name"
    assert kinds["가상부"] == "role"
    assert kinds["예시행사"] == "event"


def test_other_names_become_edges_and_unlisted_words_take_the_target_kind() -> None:
    plan = plan_graph(_TERMS, _SEEDS, [])
    assert _kinds(plan)["옛가상부"] == "role"
    other = [edge for edge in plan.edges if edge.kind == "other_name"]
    assert other == [
        EdgeSpec(
            ("role", "옛가상부"),
            ("role", "가상부"),
            "other_name",
            "seed",
            {"relation": "former", "from": "2098-1"},
        ),
        EdgeSpec(
            ("role", "예시단"),
            ("role", "가상부"),
            "other_name",
            "seed",
            {"relation": "parallel", "note": "같이 쓰인다."},
        ),
    ]


def test_documents_become_code_nodes_with_category_and_semester() -> None:
    plan = plan_graph(_TERMS, None, _DOCS)
    docs = {node.key: node for node in plan.nodes if node.kind == "document"}
    assert docs["doc-a"] == NodeSpec(
        "document", "doc-a", "2098.pdf", "code", {"category": "운영/회칙", "semester": "2098-1"}
    )
    assert len(docs) == 3


def test_series_link_files_in_order_and_count_missing_ones() -> None:
    plan = plan_graph(_TERMS, _SEEDS, _DOCS)
    in_series = [edge for edge in plan.edges if edge.kind == "in_series"]
    assert [(edge.src, edge.attrs["position"]) for edge in in_series] == [
        (("document", "doc-a"), 1),
        (("document", "doc-b"), 2),
    ]
    assert plan.missing_series_files == 1
    series = [node for node in plan.nodes if node.kind == "series"]
    assert series == [NodeSpec("series", "예시규칙", "예시규칙", "seed", {"history": True})]


def test_without_seeds_only_term_words_and_documents() -> None:
    plan = plan_graph(_TERMS, None, _DOCS)
    assert Counter(node.kind for node in plan.nodes) == {"name": 3, "document": 3}
    assert plan.edges == []


def test_example_seeds_file_plans_cleanly() -> None:
    from api.app.kg.seeds import load_seeds

    seeds = load_seeds(Path("prompts/seeds.example.yaml"))
    plan = plan_graph(parse_terms({}), seeds, [])
    assert plan.missing_series_files == 2
    assert Counter(edge.kind for edge in plan.edges) == {"other_name": 2}
