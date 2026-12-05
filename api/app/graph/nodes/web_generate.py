"""Explicit Anthropic web-search fallback generation.

명시적으로 선택한 Anthropic 웹 검색 폴백 생성.
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.graph.history import prepend_history
from api.app.graph.state import State
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    complete_with_web_search,
    fallback_system_blocks,
)
from api.app.llm.chat_backend import web_search_available

WEB_DISCLAIMER = "(웹 검색 결과 — 동아리 내부 자료 아님)"
WEB_OFF_MESSAGE = (
    "웹 검색은 지금 꺼져 있습니다 (로컬 모델 사용 중). 자료 검색이나 일반 모드를 이용해 주세요."
)


def web_generate_node(state: State) -> dict[str, Any]:
    """Generate from public web results after explicit user consent.

    사용자의 명시적 동의 뒤 공개 웹 결과로 답한다.
    """
    assert "query" in state
    # Anthropic server tool only; the local backend never sends the question out.
    # Anthropic 서버 도구 전용. 로컬 백엔드는 질문을 밖으로 보내지 않는다.
    if not web_search_available():
        return {"answer": WEB_OFF_MESSAGE, "model_used": "none", "citations": []}
    user_text = prepend_history(f"질문: {state['query']}", state.get("history", []))
    try:
        answer, citations = complete_with_web_search(
            model=settings.model_sonnet,
            system_blocks=fallback_system_blocks("web", state.get("user_memory")),
            user_text=user_text,
            max_tokens=settings.max_tokens_generate,
            max_uses=settings.web_search_max_uses,
            effort=settings.sonnet_effort_other,
        )
    except ModelRefusalError:
        return {"answer": REFUSAL_ANSWER, "model_used": settings.model_sonnet, "citations": []}
    body = answer.strip()
    return {
        "answer": f"{WEB_DISCLAIMER}\n{body}" if body else WEB_DISCLAIMER,
        "model_used": settings.model_sonnet,
        "citations": citations,
    }
