"""Answers without document or web evidence: small talk, or the 일반 답 choice.

문서나 웹 근거 없이 쓰는 답: 가벼운 말, 또는 사용자가 고른 일반 답.
"""

from __future__ import annotations

from typing import Any

from api.app.core.clock import now_kst
from api.app.core.config import settings
from api.app.core.weather import current_weather, weather_line
from api.app.graph.history import prepend_history
from api.app.graph.state import State
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    fallback_system_blocks,
)
from api.app.llm.chat_backend import answer_model, complete, web_open_to
from api.app.rag.answer import today_line
from api.app.rag.needs_web import needs_web

PLAIN_DISCLAIMER = "(동아리 자료·웹 근거 없음 — 일반 지식 답변)"
# A greeting, thanks, small talk or a light question needs no disclaimer, just a short
# reply to what was said: a greeting for a greeting, a short answer for a light question.
# The router says which message is one; there is no phrase list (운하 2027-01-02).
# The wording before called every such message a greeting and told the model to ask how
# it can help, so a member's "오늘 뭐 마실까?" got a greeting and a question back (live,
# 2027-01-02: of 51 replies to 17 light messages, 39 of the 42 that were not greetings
# asked how to help; with this wording, 5). Rules moved into the system message were
# measured too and not taken: "아아랑 뜨아 중에 골라줘" got a wrong answer every time
# (운하 2027-01-02).
# 인사·감사·잡담·가벼운 물음에는 고지 없이 상대가 한 말에 맞는 짧은 답만. 인사에는
# 인사로, 가벼운 물음에는 짧은 답으로. 어떤 메시지가 그런 말인지는 라우터가 정한다.
# 문구 목록은 없다 (운하 2027-01-02).
# 이전 문구는 이런 말을 모두 인사라고 하고 무엇을 도울지 묻게 해서, 부원의 "오늘 뭐
# 마실까?"에 인사와 되묻기가 나왔다 (2027-01-02 라이브: 가벼운 말 17개의 답 51개 가운데
# 인사가 아닌 42개 중 39개가 무엇을 도울지 물었고, 이 문구로는 5개). 규칙을 system
# 메시지로 옮기는 안도 쟀지만 쓰지 않는다: "아아랑 뜨아 중에 골라줘"에 매번 틀린 답을
# 했다 (운하 2027-01-02).
SMALL_TALK_HINT = (
    "(찾아볼 자료가 없는 가벼운 말이다. 상대가 한 말에 맞춰 한두 문장으로 답한다. "
    "인사에는 인사로 답하고, 가볍게 물으면 그 물음에 짧게 답한다. "
    "자료나 동아리 현황을 늘어놓지 않는다.)"
)
SMALL_TALK_MAX_TOKENS = 200
# Said with the weather line of a small-talk turn. Light talk in a coffee and tea club is
# often about what to drink, and the model used to guess the weather ("날씨가 쌀쌀하니",
# 3 of 51 replies). The reading goes before the hint, which stays last (운하 2027-01-02).
# 가벼운 말 턴의 날씨 줄에 붙는 말. 커피·차 동아리의 가벼운 말은 무엇을 마실지인 때가
# 많고, 모델은 날씨를 짐작해서 말했다("날씨가 쌀쌀하니", 답 51개 중 3개). 관측값은 힌트
# 앞에 두고, 힌트가 마지막이다 (운하 2027-01-02).
SMALL_TALK_WEATHER_USE = "상대가 날씨나 마실 것을 말할 때만 쓴다."
# Where this asker has no web search, a question for sources or news gets this instead of
# a guess (rag/needs_web, eval H-04). Club questions with a year keep the model's answer:
# its rules already say club facts are unknown here and point to 운영진.
# 이 사람에게 웹 검색이 없을 때 출처·소식을 묻는 질문은 추측 대신 이 답을 받는다
# (rag/needs_web, 평가 H-04). 연도가 든 동아리 질문은 모델 답 그대로: 규칙이 이미
# 동아리 사실은 모른다고 하고 운영진을 안내한다.
NO_WEB_MESSAGE = (
    "웹 검색이 꺼져 있어 최신 정보나 출처는 확인할 수 없어요. 뉴스나 공식 사이트에서 확인해 주세요."
)


def plain_generate_node(state: State) -> dict[str, Any]:
    """Generate without document or web evidence.

    문서나 웹 근거 없이 답한다.
    """
    assert "query" in state
    # No picked route means the router itself placed this message as chat: small talk.
    # A picked route (the 일반 답 button) is a real question answered without material,
    # so it keeps the disclaimer (운하 2027-01-02).
    # 고른 라우트가 없으면 라우터가 스스로 이 메시지를 대화로 분류한 것이다: 가벼운
    # 말이다. 고른 라우트(일반 답 버튼)는 자료 없이 답하는 진짜 질문이라 고지를 그대로
    # 붙인다 (운하 2027-01-02).
    small_talk = state.get("forced_route") is None
    asked = state.get("question") or state["query"]
    if not small_talk and not web_open_to(state.get("user")) and needs_web(asked, now_kst().year):
        return {"answer": NO_WEB_MESSAGE, "model_used": "none", "citations": []}
    question = f"질문: {state['query']}"
    weather = current_weather() if small_talk else None
    if weather is not None:
        question = f"{question}\n{weather_line(weather, SMALL_TALK_WEATHER_USE)}"
    hint = SMALL_TALK_HINT if small_talk else today_line()
    question = f"{question}\n{hint}"
    user_text = prepend_history(question, state.get("history", []))
    model = answer_model(settings.model_sonnet, state.get("answer_backend"))
    try:
        answer = complete(
            model=model,
            system_blocks=fallback_system_blocks("plain", state.get("user_memory")),
            user_text=user_text,
            max_tokens=SMALL_TALK_MAX_TOKENS if small_talk else settings.max_tokens_generate,
            effort=settings.sonnet_effort_other,
            backend=state.get("answer_backend"),
        )
    except ModelRefusalError:
        return {"answer": REFUSAL_ANSWER, "model_used": model, "citations": []}
    body = answer.strip()
    if small_talk and body:
        return {"answer": body, "model_used": model, "citations": []}
    return {
        "answer": f"{PLAIN_DISCLAIMER}\n{body}" if body else PLAIN_DISCLAIMER,
        "model_used": model,
        "citations": [],
    }
