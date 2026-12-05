"""Deterministic consent prompt after exhausted low-confidence RAG.

저신뢰 RAG 재시도 소진 뒤 반환하는 결정적 동의 요청.
"""

from __future__ import annotations

from typing import Any

from api.app.graph.state import State
from api.app.llm.chat_backend import web_search_available

OFFER_WEB_MESSAGE = "문서 검색에 실패했습니다. 웹 검색을 시도해보시겠습니까?"
# Local backend (answer_backend=local): web search does not exist, so nothing to offer.
# 로컬 백엔드(answer_backend=local): 웹 검색이 없으니 제안할 것도 없다.
LOCAL_NO_DOCS_MESSAGE = "관련 자료를 찾지 못했습니다. 질문을 바꿔 다시 물어봐 주세요."


def offer_web_node(state: State) -> dict[str, Any]:
    """End the RAG turn with a web-search offer.

    웹 검색 제안으로 RAG 턴을 종료한다.
    """
    assert "query" in state
    if not web_search_available():
        return {"answer": LOCAL_NO_DOCS_MESSAGE, "model_used": "none", "citations": []}
    return {
        "answer": OFFER_WEB_MESSAGE,
        "model_used": "none",
        "offer": "web_search",
        "citations": [],
    }
