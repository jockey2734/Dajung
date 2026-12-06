"""file_list node: a "which files" question is answered from metadata, else searched.

file_list 노드: '어떤 파일' 질문은 메타데이터로 답하고, 아니면 검색으로 넘긴다.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph import graph as graph_mod
from api.app.graph.nodes import file_list as node_mod
from api.app.graph.nodes.cite import cite_node
from api.app.graph.state import State

_USER = {"id": "u", "role": "staff"}
_FILES = [
    {
        "doc_id": "b1",
        "source_file": "가상 예산안.xlsx",
        "doc_type": "budget",
        "category": "재정/예산안",
        "semester": "2025-1",
    }
]


def _state(question: str) -> State:
    return {"query": question, "question": question, "user": _USER}


def test_a_file_list_question_is_answered_and_cited(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(node_mod, "files_for", lambda question, user: ("예산", _FILES))
    out = node_mod.file_list_node(_state("예산안 파일들 뭐가 있어?"))
    assert out["file_list_hit"] is True
    assert out["model_used"] == "none"
    assert "가상 예산안.xlsx (2025-1) [1]" in out["answer"]
    cited = cite_node({**_state("q"), **out})  # type: ignore[typeddict-item]
    assert [c["source_file"] for c in cited["citations"]] == ["가상 예산안.xlsx"]


@pytest.mark.parametrize("found", [None, ("예산", [])], ids=["not-a-list", "no-files"])
def test_anything_else_goes_on_to_search(
    monkeypatch: pytest.MonkeyPatch, found: tuple[str, list[dict[str, Any]]] | None
) -> None:
    monkeypatch.setattr(node_mod, "files_for", lambda question, user: found)
    assert node_mod.file_list_node(_state("회비는 얼마예요?")) == {"file_list_hit": False}


def test_a_store_error_goes_on_to_search(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(question: str, user: dict[str, str]) -> None:
        raise ConnectionError("qdrant down")

    monkeypatch.setattr(node_mod, "files_for", boom)
    assert node_mod.file_list_node(_state("예산 파일 뭐 있어?")) == {"file_list_hit": False}


def test_file_list_sits_between_router_and_search() -> None:
    edges = {(e.source, e.target) for e in graph_mod.build_graph().get_graph().edges}
    assert ("router", "file_list") in edges
    assert ("file_list", "kg_expand") in edges
    assert ("file_list", "cite") in edges
    assert ("router", "kg_expand") not in edges
