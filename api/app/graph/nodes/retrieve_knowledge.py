"""Knowledge retrieval node — hybrid search, no doc_type restriction (§8.15.1).

지식 검색 노드 — 하이브리드 검색, doc_type 제한 없음 (§8.15.1).
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.graph.state import State
from api.app.rag.clock_words import with_clock_words
from api.app.rag.minutes_question import with_minutes
from api.app.rag.qdrant_store import build_permission_filter, hybrid_search


def retrieve_knowledge(state: State) -> dict[str, list[dict[str, Any]]]:
    """Embed the query and run hybrid search under the permission filter.

    쿼리를 임베딩해 권한 필터 하에 하이브리드 검색한다.
    """
    assert "query" in state and "user" in state
    from api.app.rag.embedder import Embedder

    # A follow-up retry searches with the earlier question (rerank node); otherwise
    # kg_expand may have added other-name words. The question itself is never rewritten.
    # 후속 재시도는 앞 질문과 함께 검색한다(리랭크 노드). 아니면 kg_expand가 다른 이름
    # 단어를 더했을 수 있다. 질문 자체는 고치지 않는다.
    text = state.get("followup_query") or state.get("search_query") or state["query"]
    # "저녁 6시" also searches as "18시" (rag/clock_words).
    # "저녁 6시"는 "18시"로도 검색한다 (rag/clock_words).
    text = with_clock_words(text)
    embedded = Embedder().encode_query(text)
    flt = build_permission_filter(state["user"])
    hits = hybrid_search(embedded.dense, embedded.sparse, flt, settings.retrieve_limit)
    # Normalize to plain dicts — every downstream node speaks dicts only. A question that
    # names the minutes also gets every minutes chunk the user may see (rag/minutes_question).
    # 평범한 dict로 정규화 — 이후 노드는 dict만 다룬다. 회의록을 가리키는 질문은 볼 수
    # 있는 회의록 청크를 모두 더 받는다 (rag/minutes_question).
    question = state.get("question") or state["query"]
    return {"candidates": with_minutes(question, state["user"], hits)}
