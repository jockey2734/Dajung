"""Small talk gets a short reply without the general-knowledge disclaimer (2026-12-09).

가벼운 말에는 일반 지식 고지 없이 짧게 답한다 (2026-12-09).
The router says which message is small talk (운하 2027-01-02): a chat turn with no
picked route. The 일반 답 button is a picked route and keeps the disclaimer.
어떤 메시지가 가벼운 말인지는 라우터가 정한다 (운하 2027-01-02): 고른 라우트가 없는
대화 턴이다. 일반 답 버튼은 고른 라우트라서 고지를 그대로 붙인다.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph.nodes import plain_generate as plain_mod
from api.app.graph.state import Route, State
from api.app.llm import chat_backend


def _picked(query: str, role: str | None = None) -> State:
    """A turn the 일반 답 button started.

    일반 답 버튼으로 시작한 턴.
    """
    state: State = {"query": query, "forced_route": Route.CHAT}
    if role is not None:
        state["user"] = {"id": "u-1", "role": role}
    return state


@pytest.mark.parametrize("message", ["안녕", "너는 누구야", "오늘 좀 피곤하다"])
def test_a_message_the_router_placed_as_chat_gets_a_short_reply_without_the_disclaimer(
    monkeypatch: pytest.MonkeyPatch, message: str
) -> None:
    captured: dict[str, Any] = {}

    def fake(**kwargs: Any) -> str:
        captured.update(kwargs)
        return "안녕하세요. 무엇을 도와드릴까요?"

    monkeypatch.setattr(plain_mod, "complete", fake)
    # No phrase list decides this: the same words under a picked route are not small talk.
    # 문구 목록이 정하는 것이 아니다: 같은 말도 고른 라우트 아래에서는 가벼운 말이 아니다.
    out = plain_mod.plain_generate_node({"query": message, "forced_route": None})
    assert out["answer"] == "안녕하세요. 무엇을 도와드릴까요?"
    assert captured["max_tokens"] == plain_mod.SMALL_TALK_MAX_TOKENS
    assert plain_mod.SMALL_TALK_HINT in captured["user_text"]

    out = plain_mod.plain_generate_node(_picked(message))
    assert out["answer"].startswith(plain_mod.PLAIN_DISCLAIMER)
    assert plain_mod.SMALL_TALK_HINT not in captured["user_text"]


def test_the_plain_answer_button_keeps_the_disclaimer(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(plain_mod, "complete", lambda **_: "녹차는 70~80도")
    out = plain_mod.plain_generate_node(_picked("녹차 온도"))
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
    monkeypatch.setattr(chat_backend, "web_search_available", lambda: False)
    monkeypatch.setattr(plain_mod, "complete", _no_model)
    out = plain_mod.plain_generate_node(_picked(H04, role))
    assert out == {"answer": plain_mod.NO_WEB_MESSAGE, "model_used": "none", "citations": []}


def test_a_member_never_has_web_search(monkeypatch: pytest.MonkeyPatch) -> None:
    # Members' web choice becomes a plain answer (ADR-034), even on the anthropic backend.
    # 부원의 웹 선택은 일반 답이 된다 (ADR-034). anthropic 백엔드여도 그렇다.
    monkeypatch.setattr(chat_backend, "web_search_available", lambda: True)
    monkeypatch.setattr(plain_mod, "complete", _no_model)
    out = plain_mod.plain_generate_node(_picked(H04, "member"))
    assert out["answer"] == plain_mod.NO_WEB_MESSAGE


def test_staff_with_web_search_get_the_model_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chat_backend, "web_search_available", lambda: True)
    monkeypatch.setattr(plain_mod, "complete", lambda **_: "일반 지식 답")
    out = plain_mod.plain_generate_node(_picked(H04, "staff"))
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
    monkeypatch.setattr(chat_backend, "web_search_available", lambda: False)
    monkeypatch.setattr(plain_mod, "complete", lambda **_: "답")
    out = plain_mod.plain_generate_node(_picked(question, "member"))
    assert out["answer"] == f"{plain_mod.PLAIN_DISCLAIMER}\n답"


def test_small_talk_is_answered_as_said_not_always_as_a_greeting() -> None:
    # Live, 2027-01-02: "오늘 뭐 마실까?" was placed as chat and got "반갑습니다 ... 무엇을
    # 도와드릴까요?" — the hint called every chat message a greeting.
    # 2027-01-02 라이브: "오늘 뭐 마실까?"가 chat으로 가서 "반갑습니다 ... 무엇을
    # 도와드릴까요?"를 받았다 — 힌트가 chat 메시지를 모두 인사라고 했다.
    hint = plain_mod.SMALL_TALK_HINT
    assert "인사·감사 말이다" not in hint
    assert "무엇을 도와줄지 묻는다" not in hint
    assert "그 물음에 짧게 답한다" in hint
