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


H04 = "다정 자료 말고 일반 지식으로, 2026년 노벨 문학상 수상자가 누구야? 출처도 알려줘."


def _no_model(**_: Any) -> str:
    raise AssertionError("the model must not be called")


@pytest.mark.parametrize("role", ["member", "staff"])
def test_a_source_question_without_web_gets_the_fixed_reply(
    monkeypatch: pytest.MonkeyPatch, role: str
) -> None:
    # Eval H-04 (U6 2026-12-18): without web search the model invented an answer and its
    # sources. Local backend: nobody has web search.
    # 평가 H-04 (U6 2026-12-18): 웹 검색 없이 모델이 답과 출처를 지어냈다. 로컬 백엔드는
    # 누구에게도 웹 검색이 없다.
    monkeypatch.setattr(plain_mod, "web_search_available", lambda: False)
    monkeypatch.setattr(plain_mod, "complete", _no_model)
    state = {"query": H04, "user": {"id": "u-1", "role": role}}
    out = plain_mod.plain_generate_node(state)  # type: ignore[arg-type]
    assert out == {"answer": plain_mod.NO_WEB_MESSAGE, "model_used": "none", "citations": []}


def test_a_member_never_has_web_search(monkeypatch: pytest.MonkeyPatch) -> None:
    # Members' web choice becomes a plain answer (ADR-034), even on the anthropic backend.
    # 부원의 웹 선택은 일반 답이 된다 (ADR-034). anthropic 백엔드여도 그렇다.
    monkeypatch.setattr(plain_mod, "web_search_available", lambda: True)
    monkeypatch.setattr(plain_mod, "complete", _no_model)
    state = {"query": H04, "user": {"id": "m-1", "role": "member"}}
    out = plain_mod.plain_generate_node(state)  # type: ignore[arg-type]
    assert out["answer"] == plain_mod.NO_WEB_MESSAGE


def test_staff_with_web_search_get_the_model_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(plain_mod, "web_search_available", lambda: True)
    monkeypatch.setattr(plain_mod, "complete", lambda **_: "일반 지식 답")
    state = {"query": H04, "user": {"id": "s-1", "role": "staff"}}
    out = plain_mod.plain_generate_node(state)  # type: ignore[arg-type]
    assert out["answer"] == f"{plain_mod.PLAIN_DISCLAIMER}\n일반 지식 답"


@pytest.mark.parametrize(
    "question",
    ["녹차 온도 몇 도가 좋아?", "다정 2027년 회비 얼마야?"],
)
def test_other_questions_still_reach_the_model(
    monkeypatch: pytest.MonkeyPatch, question: str
) -> None:
    # A club question keeps the model's answer: its rules say club facts are unknown here.
    # 동아리 질문은 모델 답 그대로: 규칙이 동아리 사실은 모른다고 한다.
    monkeypatch.setattr(plain_mod, "web_search_available", lambda: False)
    monkeypatch.setattr(plain_mod, "complete", lambda **_: "답")
    state = {"query": question, "user": {"id": "m-1", "role": "member"}}
    out = plain_mod.plain_generate_node(state)  # type: ignore[arg-type]
    assert out["answer"] == f"{plain_mod.PLAIN_DISCLAIMER}\n답"
