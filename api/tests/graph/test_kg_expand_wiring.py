"""kg_expand in the compiled graph: placement, unclear bypass, no carry-over.

컴파일된 그래프의 kg_expand: 위치, unclear 우회, 턴 간 잔존 없음.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph import graph as graph_mod
from api.app.graph.nodes import kg_expand as kg_expand_mod
from api.app.graph.state import Route, State
from api.app.ingest.terms import parse_terms
from api.app.kg.expand import OtherNameLink

_TERMS = parse_terms({"keep": ["가상부"]})
_LINKS = [OtherNameLink("옛가상부", "가상부", "former")]
_USER = {"id": "u", "role": "staff"}
_RERANKED: list[dict[str, Any]] = [
    {"payload": {"text": "본문", "source_file": "a.md"}, "rerank_score": 0.9}
]


def test_kg_expand_sits_between_router_and_retrieval() -> None:
    edges = {(e.source, e.target) for e in graph_mod.build_graph().get_graph().edges}
    # A "which files" question is answered before search (plan J); the rest go on here.
    # '어떤 파일' 질문은 검색 전에 답한다 (계획 J). 나머지는 여기로 온다.
    assert ("file_list", "kg_expand") in edges
    assert ("kg_expand", "retrieve_knowledge") in edges
    assert ("kg_expand", "retrieve_handover") in edges
    assert ("router", "clarify") in edges
    assert ("router", "retrieve_knowledge") not in edges
    assert ("router", "retrieve_handover") not in edges
    # Rerank retries go straight back to retrieval and keep this turn's search words.
    # 리랭크 재시도는 검색으로 바로 돌아가 이번 턴의 검색어를 그대로 쓴다.
    assert ("rerank", "kg_expand") not in edges


async def test_words_and_notes_do_not_carry_into_the_next_turn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_load() -> list[OtherNameLink] | None:
        return _LINKS

    monkeypatch.setattr(settings, "kg_enabled", True)
    monkeypatch.setattr(kg_expand_mod, "load_links", fake_load)
    monkeypatch.setattr(kg_expand_mod, "get_terms", lambda: _TERMS)
    searched: list[str | None] = []
    blocks: list[str | None] = []

    def fake_retrieve(state: State) -> dict[str, Any]:
        searched.append(state.get("search_query"))
        return {"candidates": _RERANKED}

    def fake_generate(state: State) -> dict[str, Any]:
        blocks.append(state.get("kg_block"))
        return {"answer": "답변 [1]", "model_used": "fake"}

    monkeypatch.setattr(
        graph_mod, "router_node", lambda s: {"route": Route.KNOWLEDGE_QUERY, "retries": 0}
    )
    monkeypatch.setattr(graph_mod, "retrieve_knowledge", fake_retrieve)
    monkeypatch.setattr(graph_mod, "permission_node", lambda s: {})
    monkeypatch.setattr(
        graph_mod, "rerank_node", lambda s: {"reranked": _RERANKED, "route_after": "generate"}
    )
    monkeypatch.setattr(graph_mod, "generate_node", fake_generate)
    monkeypatch.setattr(graph_mod, "cite_node", lambda s: {"citations": []})
    app = graph_mod.build_graph()
    config = {"configurable": {"thread_id": "kg-expand-two-turns"}}

    await app.ainvoke({"query": "옛가상부 회의록", "user": _USER}, config)
    await app.ainvoke({"query": "차 우리는 법", "user": _USER}, config)

    assert searched == ["옛가상부 회의록\n관련 용어: 가상부", None]
    assert blocks[0] is not None and blocks[0].startswith("## 용어 메모\n")
    assert blocks[1] is None


async def test_unclear_questions_skip_kg_expand(monkeypatch: pytest.MonkeyPatch) -> None:
    async def forbidden(state: State) -> dict[str, Any]:
        raise AssertionError("kg_expand must not run for unclear questions")

    monkeypatch.setattr(graph_mod, "router_node", lambda s: {"route": Route.UNCLEAR, "retries": 0})
    monkeypatch.setattr(graph_mod, "kg_expand_node", forbidden)
    monkeypatch.setattr(graph_mod, "clarify_node", lambda s: {"answer": "어떤 자료를 찾으세요?"})
    out = await graph_mod.build_graph().ainvoke(
        {"query": "그거", "user": _USER}, {"configurable": {"thread_id": "kg-expand-unclear"}}
    )
    assert out["answer"] == "어떤 자료를 찾으세요?"
