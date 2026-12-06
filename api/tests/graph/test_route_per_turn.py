"""Each chat turn is routed afresh, though the graph keeps State per session.

그래프가 세션마다 State를 보존해도 채팅 턴마다 라우트를 새로 정한다.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph import graph as graph_mod
from api.app.graph.nodes import router as router_mod
from api.app.graph.state import Route, State

_USER = {"id": "u", "email": "e", "role": "staff"}
_RERANKED: list[dict[str, Any]] = [
    {"payload": {"text": "본문", "source_file": "a.md"}, "rerank_score": 0.9}
]


def _wire(monkeypatch: pytest.MonkeyPatch, replies: dict[str, str]) -> list[str]:
    asked: list[str] = []

    async def fake_chat(*args: object, **kwargs: Any) -> str:
        content = str(kwargs["messages"][0]["content"])
        # The router prompt itself contains short words like "음", so take the longest
        # question found in it.
        # 라우터 프롬프트에도 "음" 같은 짧은 글자가 있어 가장 긴 일치 질문을 고른다.
        query = max((q for q in replies if q in content), key=len)
        asked.append(query)
        return replies[query]

    monkeypatch.setattr(router_mod._client, "chat", fake_chat)
    monkeypatch.setattr(graph_mod, "retrieve_knowledge", lambda s: {"candidates": _RERANKED})
    monkeypatch.setattr(graph_mod, "retrieve_handover", lambda s: {"candidates": _RERANKED})
    monkeypatch.setattr(graph_mod, "permission_node", lambda s: {})

    def fake_rerank(state: State) -> dict[str, Any]:
        after = "generate_handover" if state["route"] == Route.HANDOVER_QUERY else "generate"
        return {"reranked": _RERANKED, "route_after": after}

    monkeypatch.setattr(graph_mod, "rerank_node", fake_rerank)
    monkeypatch.setattr(graph_mod, "generate_node", lambda s: {"answer": "답 [1]"})
    monkeypatch.setattr(graph_mod, "generate_handover", lambda s: {"answer": "답 [1]"})
    monkeypatch.setattr(graph_mod, "cite_node", lambda s: {"citations": []})
    return asked


async def test_a_model_routed_turn_does_not_stick_to_the_session(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked = _wire(
        monkeypatch,
        {
            "총무 인수인계 해줘": '{"route": "handover_query"}',
            "회비는 얼마예요?": '{"route": "knowledge_query"}',
        },
    )
    app = graph_mod.build_graph()
    config = {"configurable": {"thread_id": "same-session"}}

    first = await app.ainvoke(
        {"query": "총무 인수인계 해줘", "user": _USER, "forced_route": None}, config
    )
    second = await app.ainvoke(
        {"query": "회비는 얼마예요?", "user": _USER, "forced_route": None}, config
    )

    assert first["route"] == Route.HANDOVER_QUERY
    assert second["route"] == Route.KNOWLEDGE_QUERY
    assert asked == ["총무 인수인계 해줘", "회비는 얼마예요?"]


async def test_a_chosen_route_applies_to_its_turn_only(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _wire(monkeypatch, {"회비는 얼마예요?": '{"route": "knowledge_query"}'})
    app = graph_mod.build_graph()
    config = {"configurable": {"thread_id": "same-session"}}

    forced = await app.ainvoke(
        {"query": "총무 인수인계", "user": _USER, "forced_route": Route.HANDOVER_QUERY}, config
    )
    auto = await app.ainvoke(
        {"query": "회비는 얼마예요?", "user": _USER, "forced_route": None}, config
    )

    assert forced["route"] == Route.HANDOVER_QUERY
    assert auto["route"] == Route.KNOWLEDGE_QUERY
    assert asked == ["회비는 얼마예요?"]
