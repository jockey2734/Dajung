"""Retrieval and rerank read kg_expand's search_query; the question is never rewritten.

검색·리랭크는 kg_expand의 search_query를 읽는다. 질문은 고치지 않는다.
"""

from __future__ import annotations

import sys
import types
from collections.abc import Callable
from typing import Any

import pytest
from qdrant_client.models import Filter

from api.app.graph.nodes import rerank as rerank_mod
from api.app.graph.nodes import retrieve_handover as handover_mod
from api.app.graph.nodes import retrieve_knowledge as knowledge_mod
from api.app.graph.state import Route, State

_USER = {"id": "staff-1", "role": "staff"}
_EXTENDED = "옛가상부 회의록\n관련 용어: 가상부"


class _Vector:
    def __init__(self) -> None:
        self.dense = [1.0, 0.0]
        self.sparse: dict[int, float] = {}


@pytest.fixture
def encoded(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    texts: list[str] = []

    class _Embedder:
        def encode_query(self, query: str) -> _Vector:
            texts.append(query)
            return _Vector()

    # A stand-in embedder module keeps the BGE-M3 model and torch out of this test.
    # 대역 임베더 모듈로 BGE-M3 모델과 torch를 이 테스트에서 빼낸다.
    module = types.ModuleType("api.app.rag.embedder")
    module.Embedder = _Embedder  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "api.app.rag.embedder", module)

    def no_hits(
        dense: list[float], sparse: dict[int, float], flt: Filter | None, limit: int
    ) -> list[Any]:
        return []

    monkeypatch.setattr(knowledge_mod, "hybrid_search", no_hits)
    monkeypatch.setattr(handover_mod, "hybrid_search", no_hits)
    return texts


@pytest.mark.parametrize("node", [knowledge_mod.retrieve_knowledge, handover_mod.retrieve_handover])
def test_retrieval_embeds_the_search_query(
    encoded: list[str], node: Callable[[State], dict[str, Any]]
) -> None:
    node({"query": "옛가상부 회의록", "search_query": _EXTENDED, "user": _USER})
    assert encoded == [_EXTENDED]


def test_retrieval_uses_the_query_when_nothing_was_added(encoded: list[str]) -> None:
    knowledge_mod.retrieve_knowledge({"query": "차 우리는 법", "search_query": None, "user": _USER})
    assert encoded == ["차 우리는 법"]


def test_rerank_scores_against_the_search_query(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[str] = []

    def fake_rerank(query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
        seen.append(query)
        return [{"payload": {}, "rerank_score": 0.9}]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)
    rerank_mod.rerank_node(
        {
            "query": "옛가상부 회의록",
            "search_query": _EXTENDED,
            "route": Route.KNOWLEDGE_QUERY,
            "candidates": [{"payload": {}, "score": 1.0}],
        }
    )
    assert seen == [_EXTENDED]
