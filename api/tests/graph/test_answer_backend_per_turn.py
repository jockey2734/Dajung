"""Answer nodes take the turn's backend from state (paid fallback, ADR-033).

답변 노드는 state에서 이번 턴의 백엔드를 받는다 (유료 대체, ADR-033).
"""

from __future__ import annotations

from types import ModuleType
from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph.nodes import generate as generate_mod
from api.app.graph.nodes import generate_handover as handover_mod
from api.app.graph.nodes import plain_generate as plain_mod


@pytest.fixture(autouse=True)
def _local(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "local")


def _capture(monkeypatch: pytest.MonkeyPatch, mod: ModuleType) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def fake_complete(**kwargs: Any) -> str:
        calls.append(kwargs)
        return "답변 [1]"

    monkeypatch.setattr(mod, "complete", fake_complete)
    return calls


def _reranked() -> list[dict[str, Any]]:
    return [
        {
            "payload": {
                "context_header": "[문서: guide.md]",
                "text": "본문",
                "source_file": "guide.md",
                "locator": "p.1",
                "category": "테스트",
                "semester": "2025-1",
            },
            "rerank_score": 0.9,
        }
    ]


def test_generate_uses_claude_on_a_paid_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _capture(monkeypatch, generate_mod)
    out = generate_mod.generate_node(
        {"query": "개완 사용법", "reranked": _reranked(), "answer_backend": "anthropic"}
    )
    assert calls[0]["backend"] == "anthropic"
    assert out["model_used"].startswith("claude-")


def test_generate_follows_the_setting_without_a_turn_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _capture(monkeypatch, generate_mod)
    out = generate_mod.generate_node({"query": "개완 사용법", "reranked": _reranked()})
    assert calls[0]["backend"] is None
    assert out["model_used"] == settings.local_answer_model


def test_handover_uses_claude_on_a_paid_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _capture(monkeypatch, handover_mod)
    out = handover_mod.generate_handover(
        {"query": "회장 인수인계", "reranked": _reranked(), "answer_backend": "anthropic"}
    )
    assert calls[0]["backend"] == "anthropic"
    assert out["model_used"] == settings.model_sonnet


def test_plain_uses_claude_on_a_paid_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _capture(monkeypatch, plain_mod)
    out = plain_mod.plain_generate_node({"query": "녹차 온도", "answer_backend": "anthropic"})
    assert calls[0]["backend"] == "anthropic"
    assert out["model_used"] == settings.model_sonnet
