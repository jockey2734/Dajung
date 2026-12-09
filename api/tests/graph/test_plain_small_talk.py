"""A greeting gets a short reply without the general-knowledge disclaimer (2026-12-09).

인사에는 일반 지식 고지 없이 짧게 답한다 (2026-12-09).
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph.nodes import plain_generate as plain_mod


def test_greeting_reply_is_short_and_has_no_disclaimer(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    def fake(**kwargs: Any) -> str:
        captured.update(kwargs)
        return "안녕하세요! 무엇을 도와드릴까요?"

    monkeypatch.setattr(plain_mod, "complete", fake)
    out = plain_mod.plain_generate_node({"query": "안녕"})
    assert out["answer"] == "안녕하세요! 무엇을 도와드릴까요?"
    assert captured["max_tokens"] == plain_mod.SMALL_TALK_MAX_TOKENS
    assert plain_mod.SMALL_TALK_HINT in captured["user_text"]


def test_other_plain_answers_keep_the_disclaimer(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(plain_mod, "complete", lambda **_: "녹차는 70~80도")
    out = plain_mod.plain_generate_node({"query": "녹차 온도"})
    assert out["answer"].startswith(plain_mod.PLAIN_DISCLAIMER)
