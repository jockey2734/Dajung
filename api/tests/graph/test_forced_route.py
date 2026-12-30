"""Forced-route bypass in the router node (Dajung.md §8.2).

라우터 노드의 강제 라우트 우회 (Dajung.md §8.2).
"""

from __future__ import annotations

import pytest

from api.app.graph.nodes import router as router_mod
from api.app.graph.state import Route, State
from api.app.llm import local_llm


async def test_preset_route_skips_the_model(monkeypatch: pytest.MonkeyPatch) -> None:
    async def boom(*args: object, **kwargs: object) -> str:
        raise AssertionError("the model must not be called when route is forced")

    monkeypatch.setattr(local_llm, "chat", boom)
    state: State = {
        "query": "아무 질문",
        "user": {"id": "u", "email": "e", "role": "staff"},
        "forced_route": Route.HANDOVER_QUERY,
    }
    out = await router_mod.router_node(state)
    assert out["route"] == Route.HANDOVER_QUERY
    assert out["retries"] == 0
