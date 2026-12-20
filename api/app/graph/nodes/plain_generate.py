"""Explicit ungrounded general-knowledge fallback generation.

명시적으로 선택한 무근거 일반 지식 폴백 생성.
"""

from __future__ import annotations

from typing import Any

from api.app.core.clock import now_kst
from api.app.core.config import settings
from api.app.core.roles import is_executive
from api.app.graph.history import prepend_history
from api.app.graph.state import State
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    fallback_system_blocks,
)
from api.app.llm.chat_backend import answer_model, complete, web_search_available
from api.app.rag.answer import today_line
from api.app.rag.needs_web import needs_web
from api.app.rag.small_talk import is_small_talk

PLAIN_DISCLAIMER = "(동아리 자료·웹 근거 없음 — 일반 지식 답변)"
# A greeting or thanks (rag/small_talk) needs no disclaimer, just a short friendly line.
# 인사·감사(rag/small_talk)에는 고지 없이 짧은 인사만.
SMALL_TALK_HINT = (
    "(인사·감사 말이다. 한두 문장으로 답하고 무엇을 도와줄지 묻는다. "
    "자료나 동아리 현황을 늘어놓지 않는다.)"
)
SMALL_TALK_MAX_TOKENS = 200
# Where this asker has no web search, a question for sources or news gets this instead of
# a guess (rag/needs_web, eval H-04). Club questions with a year keep the model's answer:
# its rules already say club facts are unknown here and point to 운영진.
# 이 사람에게 웹 검색이 없을 때 출처·소식을 묻는 질문은 추측 대신 이 답을 받는다
# (rag/needs_web, 평가 H-04). 연도가 든 동아리 질문은 모델 답 그대로: 규칙이 이미
# 동아리 사실은 모른다고 하고 운영진을 안내한다.
NO_WEB_MESSAGE = (
    "웹 검색이 꺼져 있어 최신 정보나 출처는 확인할 수 없어요. 뉴스나 공식 사이트에서 확인해 주세요."
)


def _web_off_for(user: dict[str, str] | None) -> bool:
    """Web search is unavailable to this asker: local backend, or a member (ADR-034).

    이 사람은 웹 검색을 쓸 수 없다: 로컬 백엔드이거나 부원(ADR-034).
    """
    role = (user or {}).get("role")
    return not web_search_available() or (role is not None and not is_executive(role))


def plain_generate_node(state: State) -> dict[str, Any]:
    """Generate without document or web evidence after explicit choice.

    사용자의 명시적 선택 뒤 문서나 웹 근거 없이 답한다.
    """
    assert "query" in state
    small_talk = is_small_talk(state["query"])
    asked = state.get("question") or state["query"]
    if not small_talk and _web_off_for(state.get("user")) and needs_web(asked, now_kst().year):
        return {"answer": NO_WEB_MESSAGE, "model_used": "none", "citations": []}
    question = f"질문: {state['query']}"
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
