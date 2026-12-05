"""Chat reply backend switch (answer_backend). No network: both clients are faked.

채팅 응답 백엔드 전환 (answer_backend). 네트워크 없음: 두 클라이언트 모두 가짜.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.core.config import settings
from api.app.llm import chat_backend

_BLOCKS: list[dict[str, Any]] = [
    {"type": "text", "text": "톤", "cache_control": {"type": "ephemeral"}},
    {"type": "text", "text": ""},
    {"type": "text", "text": "규칙"},
]


def _never(*args: Any, **kwargs: Any) -> str:
    raise AssertionError("must not be called")


def _local(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def fake_chat_once(host: str, model: str, prompt: str, **kwargs: Any) -> str:
        calls.append({"host": host, "model": model, "prompt": prompt, **kwargs})
        return "로컬 답."

    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(chat_backend.ollama_client, "chat_once", fake_chat_once)
    monkeypatch.setattr(chat_backend.anthropic_client, "complete", _never)
    return calls


def test_anthropic_backend_passes_the_call_through(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[Any, ...]] = []

    def fake_complete(*args: Any) -> str:
        seen.append(args)
        return "클로드 답."

    monkeypatch.setattr(chat_backend.anthropic_client, "complete", fake_complete)
    monkeypatch.setattr(chat_backend.ollama_client, "chat_once", _never)
    out = chat_backend.complete("claude-sonnet-5-5", _BLOCKS, "질문", 4096, "high")
    assert out == "클로드 답."
    assert seen == [("claude-sonnet-5-5", _BLOCKS, "질문", 4096, "high")]


def test_local_backend_sends_rules_as_system_to_the_local_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _local(monkeypatch)
    out = chat_backend.complete("claude-haiku-5-5", _BLOCKS, "질문", 200, None)
    assert out == "로컬 답."
    assert calls == [
        {
            "host": settings.ollama_base_url,
            "model": settings.local_answer_model,
            "prompt": "질문",
            "system": "톤\n\n규칙",
            "max_tokens": 200,
            "timeout_s": settings.local_answer_timeout_s,
            "temperature": settings.local_answer_temperature,
        }
    ]


def test_local_backend_without_system_blocks_sends_no_system(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _local(monkeypatch)
    chat_backend.complete("claude-haiku-5-5", [], "제목 지어줘", 200)
    assert calls[0]["system"] is None


def test_local_prompt_over_the_cap_loses_its_tail(monkeypatch: pytest.MonkeyPatch) -> None:
    # Sources come last in the prompt and are ranked, so the tail is the cheapest to lose.
    # 자료는 프롬프트 끝에 순위대로 붙으므로 끝부분을 잃는 것이 가장 덜 아프다.
    calls = _local(monkeypatch)
    monkeypatch.setattr(settings, "local_answer_max_prompt_chars", 100)
    blocks = [{"type": "text", "text": "규" * 20}]
    chat_backend.complete("m", blocks, "질" * 30 + "자" * 200, 100)
    prompt = calls[0]["prompt"]
    assert len(calls[0]["system"]) + len(prompt) <= 100
    assert prompt.startswith("질" * 30)
    assert prompt.endswith(chat_backend.TRIMMED_NOTE)


def test_local_prompt_under_the_cap_is_untouched(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _local(monkeypatch)
    chat_backend.complete("m", _BLOCKS, "질문", 100)
    assert calls[0]["prompt"] == "질문"


@pytest.mark.parametrize(
    ("backend", "expected"),
    [("anthropic", "claude-sonnet-5-5"), ("local", "qwen3.5:9b")],
)
def test_answer_model_names_the_model_that_will_reply(
    monkeypatch: pytest.MonkeyPatch, backend: str, expected: str
) -> None:
    monkeypatch.setattr(settings, "answer_backend", backend)
    assert chat_backend.answer_model("claude-sonnet-5-5") == expected


@pytest.mark.parametrize(
    ("model", "provider"),
    [("claude-haiku-5-5", "anthropic"), ("qwen3.5:9b", "ollama"), ("none", "none"), ("", "none")],
)
def test_provider_of(model: str, provider: str) -> None:
    assert chat_backend.provider_of(model) == provider


def test_web_search_needs_the_anthropic_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    assert chat_backend.web_search_available() is True
    monkeypatch.setattr(settings, "answer_backend", "local")
    assert chat_backend.web_search_available() is False
