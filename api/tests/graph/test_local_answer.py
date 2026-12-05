"""answer_backend=local: every chat reply path goes through chat_backend and names qwen.

answer_backend=local: 모든 채팅 응답 경로가 chat_backend를 거치고 qwen을 이름으로 남긴다.
"""

from __future__ import annotations

import inspect
from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph.nodes import generate as generate_mod
from api.app.graph.nodes import generate_handover as handover_mod
from api.app.graph.nodes import plain_generate as plain_mod
from api.app.graph.state import State
from api.app.jobs import memory as memory_mod
from api.app.llm import chat_backend
from api.app.rag import answer as answer_mod
from api.app.routes import chat as chat_mod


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


@pytest.fixture
def local(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    monkeypatch.setattr(settings, "answer_backend", "local")
    calls: list[dict[str, Any]] = []

    def fake_complete(**kwargs: Any) -> str:
        calls.append(kwargs)
        return "답변 [1]"

    for module in (generate_mod, handover_mod, plain_mod):
        monkeypatch.setattr(module, "complete", fake_complete)
    return calls


@pytest.mark.parametrize(
    ("node", "state"),
    [
        (generate_mod.generate_node, {"query": "개완?", "reranked": _reranked()}),
        (handover_mod.generate_handover, {"query": "총무 인수인계", "reranked": _reranked()}),
        (plain_mod.plain_generate_node, {"query": "녹차란?"}),
    ],
)
def test_reply_nodes_name_the_local_model(
    local: list[dict[str, Any]], node: Any, state: dict[str, Any]
) -> None:
    out = node(State(**state))  # type: ignore[typeddict-item]
    assert out["model_used"] == settings.local_answer_model
    assert local[0]["model"] == settings.local_answer_model


def test_reply_nodes_use_the_backend_switch() -> None:
    for module in (generate_mod, handover_mod, plain_mod, answer_mod):
        assert module.complete is chat_backend.complete


def test_memory_job_uses_the_backend_switch() -> None:
    for function in (memory_mod.update_all_user_memory, memory_mod.update_user_memory):
        default = inspect.signature(function).parameters["complete_fn"].default
        assert default is chat_backend.complete


async def test_session_title_uses_the_backend_switch(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[Any, ...]] = []

    def fake_complete(*args: Any) -> str:
        seen.append(args)
        return '"개완 사용법"'

    monkeypatch.setattr(chat_backend, "complete", fake_complete)
    assert await chat_mod._haiku_title("개완 어떻게 써?", "이렇게 씁니다.") == "개완 사용법"
    assert len(seen) == 1
