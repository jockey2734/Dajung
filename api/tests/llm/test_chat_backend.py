"""Chat reply backend switch (answer_backend). No network: both clients are faked.

채팅 응답 백엔드 전환 (answer_backend). 네트워크 없음: 두 클라이언트 모두 가짜.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from api.app.core.config import settings
from api.app.llm import anthropic_client, chat_backend, local_llm
from api.app.llm.stray_words import LANGUAGE_RULE

_BLOCKS: list[dict[str, Any]] = [
    {"type": "text", "text": "톤", "cache_control": {"type": "ephemeral"}},
    {"type": "text", "text": ""},
    {"type": "text", "text": "규칙"},
]


def _never(*args: Any, **kwargs: Any) -> str:
    raise AssertionError("must not be called")


def _local(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def fake_chat_once(prompt: str, **kwargs: Any) -> str:
        calls.append({"prompt": prompt, **kwargs})
        return "로컬 답."

    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(local_llm, "chat_once", fake_chat_once)
    monkeypatch.setattr(anthropic_client, "complete", _never)
    return calls


def test_anthropic_backend_passes_the_call_through(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[Any, ...]] = []

    def fake_complete(*args: Any) -> str:
        seen.append(args)
        return "클로드 답."

    monkeypatch.setattr(anthropic_client, "complete", fake_complete)
    monkeypatch.setattr(local_llm, "chat_once", _never)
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
            "prompt": "질문",
            "system": f"톤\n\n규칙\n\n{LANGUAGE_RULE}",
            "max_tokens": 200,
            "timeout_s": settings.local_answer_timeout_s,
            "temperature": settings.local_answer_temperature,
        }
    ]


def test_local_backend_without_system_blocks_sends_the_language_rule_alone(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _local(monkeypatch)
    chat_backend.complete("claude-haiku-5-5", [], "제목 지어줘", 200)
    assert calls[0]["system"] == LANGUAGE_RULE


def test_local_prompt_over_the_cap_loses_its_tail(monkeypatch: pytest.MonkeyPatch) -> None:
    # Sources come last in the prompt and are ranked, so the tail is the cheapest to lose.
    # 자료는 프롬프트 끝에 순위대로 붙으므로 끝부분을 잃는 것이 가장 덜 아프다.
    calls = _local(monkeypatch)
    cap = 100 + len(LANGUAGE_RULE)
    monkeypatch.setattr(settings, "local_answer_max_prompt_chars", cap)
    blocks = [{"type": "text", "text": "규" * 20}]
    chat_backend.complete("m", blocks, "질" * 30 + "자" * 200, 100)
    prompt = calls[0]["prompt"]
    assert len(calls[0]["system"]) + len(prompt) <= cap
    assert prompt.startswith("질" * 30)
    assert prompt.endswith(chat_backend.TRIMMED_NOTE)


def test_local_prompt_under_the_cap_is_untouched(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _local(monkeypatch)
    chat_backend.complete("m", _BLOCKS, "질문", 100)
    assert calls[0]["prompt"] == "질문"


@pytest.mark.parametrize(
    ("backend", "expected"),
    [("anthropic", "claude-sonnet-5-5"), ("local", settings.llama_cpp_model)],
)
def test_answer_model_names_the_model_that_will_reply(
    monkeypatch: pytest.MonkeyPatch, backend: str, expected: str
) -> None:
    monkeypatch.setattr(settings, "answer_backend", backend)
    assert chat_backend.answer_model("claude-sonnet-5-5") == expected


@pytest.mark.parametrize(
    ("model", "provider"),
    [("claude-haiku-5-5", "anthropic"), ("gemma-4", "llama_cpp"), ("none", "none"), ("", "none")],
)
def test_provider_of(model: str, provider: str) -> None:
    assert chat_backend.provider_of(model) == provider


def test_without_search_keys_web_search_needs_the_anthropic_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert chat_backend.web_search_available() is True
    monkeypatch.setattr(settings, "answer_backend", "local")
    assert chat_backend.web_search_available() is False
    # One key alone is not a search.
    # 키 하나만으로는 검색이 아니다.
    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    assert chat_backend.web_search_available() is False
    assert chat_backend.web_open_to({"id": "u-1", "role": "owner"}) is False


def test_anthropic_web_search_stays_with_executives(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    assert chat_backend.web_open_to({"id": "u-1", "role": "member"}) is False
    assert chat_backend.web_open_to({"id": "u-1", "role": "staff"}) is True
    assert chat_backend.web_open_to(None) is True


@pytest.mark.parametrize("backend", ["local", "anthropic"])
def test_our_own_search_opens_web_search_to_everyone(
    monkeypatch: pytest.MonkeyPatch, backend: str
) -> None:
    # 운하 2027-01-02: members search the web too.
    # 운하 2027-01-02: 부원도 웹 검색을 쓴다.
    monkeypatch.setattr(settings, "answer_backend", backend)
    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    monkeypatch.setattr(settings, "naver_client_secret", "secret-test")
    assert chat_backend.web_search_available() is True
    for role in ("member", "staff", "president", "owner"):
        assert chat_backend.web_open_to({"id": "u-1", "role": role}) is True
    assert chat_backend.web_open_to(None) is True


def _local_replies(monkeypatch: pytest.MonkeyPatch, *replies: str) -> list[dict[str, Any]]:
    """Local backend whose model answers `replies` in order.

    모델이 `replies`를 차례로 답하는 로컬 백엔드.
    """
    calls: list[dict[str, Any]] = []
    queue = list(replies)

    def fake_chat_once(prompt: str, **kwargs: Any) -> str:
        calls.append({"prompt": prompt, **kwargs})
        return queue.pop(0)

    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(local_llm, "chat_once", fake_chat_once)
    return calls


_SOURCES = "자료:\n[1] 커피 우림법은 동아리방 벽면에 있다."


def test_local_answer_with_a_chinese_word_is_repaired(monkeypatch: pytest.MonkeyPatch) -> None:
    # Live, 2026-12-05: qwen3.5:9b wrote "커피冲泡 시" in a Korean answer.
    # 2026-12-05 실제: qwen3.5:9b가 한국어 답에 "커피冲泡 시"라고 썼다.
    calls = _local_replies(
        monkeypatch, "커피冲泡 시 벽면을 보세요 [1].", "커피를 우릴 때 벽면을 보세요 [1]."
    )
    out = chat_backend.complete("m", _BLOCKS, _SOURCES, 300)
    assert out == "커피를 우릴 때 벽면을 보세요 [1]."
    assert len(calls) == 2
    repair = calls[1]
    assert "커피冲泡" in repair["prompt"]
    assert repair["prompt"].endswith("커피冲泡 시 벽면을 보세요 [1].")
    assert repair["temperature"] == 0
    assert repair["max_tokens"] == 300


def test_clean_local_answer_is_not_sent_back(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _local_replies(monkeypatch, "벽면 안내를 따르세요 [1].")
    assert chat_backend.complete("m", _BLOCKS, _SOURCES, 300) == "벽면 안내를 따르세요 [1]."
    assert len(calls) == 1


def test_repair_that_drops_a_marker_is_thrown_away(monkeypatch: pytest.MonkeyPatch) -> None:
    original = "커피冲泡 시 벽면을 보세요 [1]."
    _local_replies(monkeypatch, original, "커피를 우릴 때 벽면을 보세요.")
    assert chat_backend.complete("m", _BLOCKS, _SOURCES, 300) == original


def test_failed_repair_keeps_the_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    # The answer is already written; a repair timeout must not fail the turn.
    # 답은 이미 나왔다. 수리 시간 초과로 턴을 실패시키지 않는다.
    original = "커피冲泡 시 벽면을 보세요 [1]."
    replies = iter([original])

    def fake_chat_once(prompt: str, **kwargs: Any) -> str:
        try:
            return next(replies)
        except StopIteration:
            raise httpx.ReadTimeout("slow") from None

    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(local_llm, "chat_once", fake_chat_once)
    assert chat_backend.complete("m", _BLOCKS, _SOURCES, 300) == original


def test_anthropic_answers_are_never_checked(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(anthropic_client, "complete", lambda *args: "茶情 그대로.")
    monkeypatch.setattr(local_llm, "chat_once", _never)
    assert chat_backend.complete("claude-sonnet-5-5", _BLOCKS, "질문", 100) == "茶情 그대로."


def test_turn_backend_overrides_the_local_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[Any, ...]] = []

    def fake_complete(*args: Any) -> str:
        seen.append(args)
        return "클로드 답."

    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(anthropic_client, "complete", fake_complete)
    monkeypatch.setattr(local_llm, "chat_once", _never)
    out = chat_backend.complete("claude-haiku-5-5", _BLOCKS, "질문", 200, None, backend="anthropic")
    assert out == "클로드 답."
    assert seen == [("claude-haiku-5-5", _BLOCKS, "질문", 200, None)]


def test_turn_backend_local_overrides_the_anthropic_setting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _local(monkeypatch)
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    out = chat_backend.complete("claude-haiku-5-5", _BLOCKS, "질문", 200, None, backend="local")
    assert out == "로컬 답."
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("setting", "backend", "local"),
    [("local", "anthropic", False), ("anthropic", "local", True), ("local", None, True)],
)
def test_answer_model_follows_the_turn_backend(
    monkeypatch: pytest.MonkeyPatch, setting: str, backend: str | None, local: bool
) -> None:
    monkeypatch.setattr(settings, "answer_backend", setting)
    expected = settings.llama_cpp_model if local else "claude-sonnet-5-5"
    assert chat_backend.answer_model("claude-sonnet-5-5", backend) == expected  # type: ignore[arg-type]


def test_local_answer_loses_authority_the_material_never_named(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The system rules mention 규약, so only the prompt (material, question) counts.
    # system 규칙에 규약이 나오므로 프롬프트(자료·질문)만 대조한다.
    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(anthropic_client, "complete", _never)
    monkeypatch.setattr(
        local_llm, "chat_once", lambda *a, **k: "동아리 규약상 물은 90℃로 씁니다 [1]."
    )
    blocks: list[dict[str, Any]] = [{"type": "text", "text": "동아리 규약을 기준으로"}]
    out = chat_backend.complete("m", blocks, "[1] 물은 90℃", 200, None)
    assert out == "물은 90℃로 씁니다 [1]."


def test_anthropic_answers_are_left_alone(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    monkeypatch.setattr(anthropic_client, "complete", lambda *a, **k: "동아리 규약상 그렇습니다.")
    monkeypatch.setattr(local_llm, "chat_once", _never)
    out = chat_backend.complete("m", _BLOCKS, "질문", 200, None)
    assert out == "동아리 규약상 그렇습니다."
