"""Graph assembly — compiles and wires the expected nodes (Dajung.md §9).

그래프 조립 — 기대한 노드들이 연결·컴파일되는지 (Dajung.md §9).
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph import graph as graph_mod
from api.app.graph.graph import build_graph
from api.app.graph.nodes import web_generate as web_mod
from api.app.graph.state import Route
from api.app.llm import local_llm


def test_graph_compiles_with_mvp1_nodes() -> None:
    app = build_graph()
    nodes = set(app.get_graph().nodes)
    expected = {
        "router",
        "retrieve_knowledge",
        "retrieve_handover",
        "permission",
        "rerank",
        "generate",
        "generate_handover",
        "clarify",
        "cite",
        "offer_web",
        "web_search",
        "web_generate",
        "plain_generate",
    }
    assert expected <= nodes
    # judge must NOT exist (ADR-012 — deferred to MVP4+).
    # judge는 존재하면 안 된다 (ADR-012 — MVP4+ 연기).
    assert "judge" not in nodes


def test_graph_edges_route_correctly() -> None:
    app = build_graph()
    edges = {(e.source, e.target) for e in app.get_graph().edges}
    assert ("retrieve_knowledge", "permission") in edges
    assert ("retrieve_handover", "permission") in edges
    assert ("permission", "rerank") in edges
    assert ("router", "clarify") in edges
    # Web and chat turns leave the router without a search (운하 2027-01-02).
    # 웹 턴과 대화 턴은 검색 없이 라우터에서 나간다 (운하 2027-01-02).
    assert ("router", "web_search") in edges
    assert ("web_search", "web_generate") in edges
    assert ("router", "plain_generate") in edges
    assert ("fx_context", "club_basics") in edges
    assert ("club_basics", "generate") in edges
    assert ("club_basics", "generate_handover") in edges
    assert ("generate", "cite") in edges
    assert ("generate_handover", "cite") in edges
    assert ("offer_web", "__end__") in edges
    assert ("web_generate", "__end__") in edges
    assert ("plain_generate", "__end__") in edges


def test_every_turn_starts_at_the_router() -> None:
    # 운하 2027-01-02: there is no second way in. The web and 일반 답 buttons are picked
    # routes the router hands on.
    # 운하 2027-01-02: 들어가는 길은 하나다. 웹·일반 답 버튼은 라우터가 넘겨 주는 고른
    # 라우트다.
    app = build_graph()
    starts = {e.target for e in app.get_graph().edges if e.source == "__start__"}
    assert starts == {"router"}


def _forbidden(state: Any) -> dict[str, Any]:
    raise AssertionError("no search node may run on this turn")


def _no_search(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(graph_mod, "retrieve_knowledge", _forbidden)
    monkeypatch.setattr(graph_mod, "retrieve_handover", _forbidden)
    monkeypatch.setattr(graph_mod, "permission_node", _forbidden)
    monkeypatch.setattr(graph_mod, "rerank_node", _forbidden)


async def test_a_picked_web_turn_never_calls_the_search_nodes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_web_complete(**kwargs: Any) -> tuple[str, list[dict[str, str]]]:
        return "공개 답변", [{"kind": "web", "title": "공식", "url": "https://example.test"}]

    _no_search(monkeypatch)
    monkeypatch.setattr(web_mod, "web_search_available", lambda: True)
    monkeypatch.setattr(web_mod, "complete_with_web_search", fake_web_complete)
    app = graph_mod.build_graph()

    out = await app.ainvoke(
        {
            "query": "질문",
            "forced_route": Route.WEB_QUERY,
            "user": {"id": "staff-1", "role": "staff"},
            "candidates": [{"payload": {"restricted": True, "text": "RESTRICTED-MUST-NOT-LEAK"}}],
        },
        {"configurable": {"thread_id": "s26-web-entry"}},
    )

    assert out["route"] == Route.WEB_QUERY
    assert out["answer"].startswith("(웹 검색 결과 — 동아리 내부 자료 아님)\n")
    assert out["citations"] == [{"kind": "web", "title": "공식", "url": "https://example.test"}]


async def test_a_message_the_model_places_as_chat_is_answered_without_a_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_chat(*args: object, **kwargs: object) -> str:
        return '{"route": "chat"}'

    _no_search(monkeypatch)
    monkeypatch.setattr(local_llm, "chat", fake_chat)
    monkeypatch.setattr(
        graph_mod, "plain_generate_node", lambda state: {"answer": "안녕하세요.", "citations": []}
    )
    app = graph_mod.build_graph()

    out = await app.ainvoke(
        {"query": "안녕", "forced_route": None, "user": {"id": "staff-1", "role": "staff"}},
        {"configurable": {"thread_id": "chat-route"}},
    )

    assert out["route"] == Route.CHAT
    assert out["answer"] == "안녕하세요."
