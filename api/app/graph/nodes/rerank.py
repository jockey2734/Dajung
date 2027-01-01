"""Rerank node + explicit next-node decision (Dajung.md §8.15.3).

리랭크 노드 + 명시적 다음 노드 결정 (Dajung.md §8.15.3).
The node writes `route_after` so the conditional edge stays a pure lookup —
no re-derivation, no retry-count ambiguity.
노드가 `route_after`를 기록해 조건부 엣지는 순수 조회만 한다 —
재계산도, retry 카운트 모호함도 없다.
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.graph.condense import standalone_question
from api.app.graph.followup import followup_search_text
from api.app.graph.state import Route, State
from api.app.rag.clock_words import with_clock_words
from api.app.rag.file_request import without_file_phrase
from api.app.rag.minutes_question import asks_for_minutes
from api.app.rag.rerank_text import strip_request_phrase
from api.app.rag.reranker import rerank

_RETRIEVE_FOR = {
    Route.HANDOVER_QUERY: "retrieve_handover",
    Route.KNOWLEDGE_QUERY: "retrieve_knowledge",
}
_GENERATE_FOR = {
    Route.HANDOVER_QUERY: "generate_handover",
    Route.KNOWLEDGE_QUERY: "generate",
    Route.CREATE_REQUEST: "generate_document",
}


def rerank_node(state: State) -> dict[str, Any]:
    """Rerank candidates and decide: a follow-up retry, generate, or no answer.

    후보를 리랭크하고 결정한다: 후속 질문 재검색, 생성, 또는 답 없음.
    """
    assert "candidates" in state and "query" in state and "route" in state
    # Score against the user's own question, minus a trailing request phrase.
    # kg_expand's added words widen the search but drag rerank scores down (measured
    # live, design §PR 3 follow-up), and `query` may carry attachment blocks.
    # 사용자의 원 질문(끝의 요청 문구 제외)으로 점수를 매긴다. kg_expand가 더한 단어는
    # 검색을 넓히지만 리랭크 점수를 끌어내리고(실측, 설계 PR 3 후속), `query`에는 첨부
    # 블록이 붙을 수 있다.
    question = state.get("question") or state["query"]
    route = state["route"]
    if route == Route.CREATE_REQUEST:
        # The closing "… 워드로 만들어줘" is about the file, not about what to find.
        # 끝의 "… 워드로 만들어줘"는 찾을 내용이 아니라 파일에 대한 말이다.
        question = without_file_phrase(question)
    # On the follow-up retry, score against what was searched: the earlier question too.
    # 후속 재시도에서는 검색한 문장(앞 질문 포함)으로 점수를 매긴다.
    scored = state.get("followup_query") or question
    # The other spelling of an hour scores too: "저녁 6시" also as "18시" (rag/clock_words).
    # 시각의 다른 표기도 채점에 넣는다: "저녁 6시"는 "18시"로도 (rag/clock_words).
    # A question that names the minutes gets minutes chunks first (rag/minutes_question).
    # 회의록을 가리키는 질문은 회의록 청크를 앞에 받는다 (rag/minutes_question).
    reranked = rerank(
        with_clock_words(strip_request_phrase(scored)),
        state["candidates"],
        minutes_first=asks_for_minutes(question),
    )
    retries = state.get("retries", 0)

    # The best score, not the first: minutes put first may score below the rest.
    # 첫 번째가 아니라 가장 높은 점수: 앞에 둔 회의록은 나머지보다 낮을 수 있다.
    top = max((float(item["rerank_score"]) for item in reranked), default=0.0)
    if top < settings.rerank_threshold:
        retry = _followup_retry(state, question, retries)
        if retry is not None:
            # Retry via the ORIGINAL route's retrieve node — keeps its filters.
            # 원래 route의 retrieve로 재시도 — 필터가 유지된다.
            return {
                "reranked": reranked,
                "retries": retries + 1,
                "route_after": _RETRIEVE_FOR.get(route, "retrieve_knowledge"),
                **retry,
            }
        if route == Route.CREATE_REQUEST:
            # No material: the document is written from the request and the
            # earlier conversation alone, so what scored low is not handed on
            # (운하 2027-01-01).
            # 자료 없음: 문서는 요청과 앞 대화만으로 쓴다. 점수가 낮은 자료는 넘기지
            # 않는다 (운하 2027-01-01).
            return {
                "reranked": [],
                "rerank_borderline": False,
                "route_after": "generate_document",
            }
        if route in _GENERATE_FOR:
            return {"reranked": reranked, "route_after": "offer_web"}
    out: dict[str, Any] = {
        "reranked": reranked,
        "rerank_borderline": top < settings.rerank_confident,
        "route_after": _GENERATE_FOR.get(route, "generate"),
    }
    hint = _answer_hint(state, question)
    if hint is not None:
        out["answer_hint"] = hint
    return out


def _answer_hint(state: State, question: str) -> str | None:
    """The follow-up as a standalone question for the answer model, or None.

    답변 모델에게 보여 줄 후속 질문의 독립 질문, 또는 None.
    Only when a follow-up retry found the material. Search then read "earlier question +
    message", but the answer model still saw only the message: asked "그중 첫 번째 차는 우림
    온도가 몇 도야?", it once took "우림" for a tea name (eval F-01, 2026-12-18). The rewrite
    names the tea; one already made for the second retry is reused.
    후속 재시도로 자료를 찾았을 때만. 검색은 "앞 질문 + 메시지"로 했지만 답변 모델은
    메시지만 봐서, "그중 첫 번째 차는 우림 온도가 몇 도야?"에서 "우림"을 차 이름으로 읽은
    적이 있다 (평가 F-01, 2026-12-18). 다시 쓴 질문은 차 이름을 담는다. 두 번째 재시도에서
    이미 만든 것이 있으면 그대로 쓴다.
    """
    if not state.get("followup_query"):
        return None
    return state.get("standalone_query") or standalone_question(question, state.get("history", []))


def _followup_retry(state: State, question: str, retries: int) -> dict[str, str] | None:
    """State for the next search retry, or None when a retry would search the same thing.

    다음 검색 재시도용 State. 재시도해도 같은 것을 검색하게 되면 None.
    Search is deterministic, so only new search text is worth a pass. A follow-up first
    tries "earlier question + message"; if that also scores low, its standalone rewrite
    (local model, graph/condense) is tried once.
    검색은 결정적이라 새 검색 문장만 시도할 가치가 있다. 후속 메시지는 먼저 "앞 질문 +
    메시지"로, 그것도 낮으면 독립 질문으로 다시 쓴 문장(로컬 모델, graph/condense)으로 한
    번 더 시도한다.
    """
    if retries >= settings.max_retries or state.get("standalone_query"):
        return None
    history = state.get("history", [])
    if not state.get("followup_query"):
        combined = followup_search_text(question, history)
        if combined is not None:
            return {"followup_query": combined}
    rewrite = standalone_question(question, history)
    if rewrite is None or rewrite == state.get("followup_query"):
        return None
    return {"followup_query": rewrite, "standalone_query": rewrite}


def route_after_rerank(state: State) -> str:
    """Conditional-edge selector — pure lookup of the node's decision.

    조건부 엣지 선택자 — 노드 결정의 순수 조회.
    """
    return state["route_after"]
