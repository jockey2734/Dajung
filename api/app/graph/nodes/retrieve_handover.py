"""Handover retrieval node — handover document family + permission (§8.15.2).

인수인계 검색 노드 — 인수인계 문서군 + 권한 (§8.15.2).
The semester hint is not a search condition: in Qdrant a `should` next to `must` is a
required OR, and the router puts the current semester on most handover questions, so it
cut every file from other semesters, with no semester, or with a year only. The hint
goes to the answer step instead (generate_handover).
학기 힌트는 검색 조건이 아니다: Qdrant에서 `must` 옆의 `should`는 필수 OR이고 라우터는
인수인계 질문 대부분에 현재 학기를 넣으므로, 다른 학기·학기 없음·연도만인 파일을 전부
잘라냈다. 힌트는 대신 답변 단계(generate_handover)로 간다.
"""

from __future__ import annotations

from typing import Any

from qdrant_client.models import Condition, FieldCondition, Filter, MatchAny

from api.app.core.config import settings
from api.app.graph.state import State
from api.app.rag.clock_words import with_clock_words
from api.app.rag.minutes_question import with_minutes
from api.app.rag.qdrant_store import build_permission_filter, hybrid_search

# Handover questions synthesize across these document kinds (system-design §3.3).
# 인수인계 질문은 이 문서 종류들을 종합한다 (system-design §3.3).
HANDOVER_DOC_TYPES = [
    "handover",
    "minutes",
    "budget",
    "checklist",
    "operation_rule",
    "admin_doc",
    "staff_roster",
]


def build_handover_filter(user: dict[str, str]) -> Filter:
    """Handover document family AND the user's permission — every semester stays.

    인수인계 문서군 AND 사용자 권한 — 모든 학기가 남는다.
    """
    must: list[Condition | Filter] = [
        FieldCondition(key="doc_type", match=MatchAny(any=HANDOVER_DOC_TYPES))
    ]
    perm = build_permission_filter(user)
    if perm is not None:
        must.append(perm)
    return Filter(must=must)


def retrieve_handover(state: State) -> dict[str, list[dict[str, Any]]]:
    """Hybrid search across the handover document family.

    인수인계 문서군 전체에 하이브리드 검색한다.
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
    flt = build_handover_filter(state["user"])
    hits = hybrid_search(embedded.dense, embedded.sparse, flt, settings.retrieve_limit)
    # A question that names the minutes also gets every minutes chunk the user may see.
    # 회의록을 가리키는 질문은 볼 수 있는 회의록 청크를 모두 더 받는다.
    question = state.get("question") or state["query"]
    return {"candidates": with_minutes(question, state["user"], hits)}
