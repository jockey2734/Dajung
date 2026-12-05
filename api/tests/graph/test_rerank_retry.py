"""Rerank node retry decision cases (Dajung.md §9).

리랭크 노드 재시도 결정 케이스 (Dajung.md §9).
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph.nodes import rerank as rerank_mod
from api.app.graph.state import Route, State


def _patch_scores(monkeypatch: pytest.MonkeyPatch, scores: list[float]) -> None:
    def fake_rerank(query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [{"payload": {"i": i}, "rerank_score": s} for i, s in enumerate(scores)]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)


@pytest.fixture(autouse=True)
def _thresholds(monkeypatch: pytest.MonkeyPatch) -> None:
    # Pin the floor and the confident line so these cases don't drift with defaults.
    # 기본값이 바뀌어도 케이스가 흔들리지 않게 하한과 확신선을 고정한다.
    monkeypatch.setattr(settings, "rerank_threshold", 0.2)
    monkeypatch.setattr(settings, "rerank_confident", 0.5)


def _state(route: Route, retries: int) -> State:
    return {
        "query": "q",
        "route": route,
        "retries": retries,
        "candidates": [{"payload": {}, "score": 1.0}],
    }


def test_low_score_first_try_retries_same_route(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.1])
    out = rerank_mod.rerank_node(_state(Route.HANDOVER_QUERY, 0))
    assert out["route_after"] == "retrieve_handover"
    assert out["retries"] == 1


def test_low_score_after_retry_offers_web(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.1])
    out = rerank_mod.rerank_node(_state(Route.HANDOVER_QUERY, settings.max_retries))
    assert out["route_after"] == "offer_web"
    assert "retries" not in out


def test_good_score_goes_straight_to_generate(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.8, 0.6])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0))
    assert out["route_after"] == "generate"


def test_confident_score_is_not_borderline(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.8, 0.6])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0))
    assert out["rerank_borderline"] is False


def test_score_between_floor_and_confident_generates_with_caution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 0.2 <= top < 0.5: answer, but flag it so generation says what the material lacks.
    # 0.2 <= 1위 < 0.5: 답하되, 생성이 자료에 없는 부분을 말하도록 표시한다.
    _patch_scores(monkeypatch, [0.3])
    out = rerank_mod.rerank_node(_state(Route.HANDOVER_QUERY, 0))
    assert out["route_after"] == "generate_handover"
    assert out["rerank_borderline"] is True
    assert "retries" not in out


def test_empty_candidates_offer_web(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, settings.max_retries))
    assert out["route_after"] == "offer_web"
    assert out["reranked"] == []


def test_route_after_rerank_pure_lookup() -> None:
    assert rerank_mod.route_after_rerank({"route_after": "generate"}) == "generate"
