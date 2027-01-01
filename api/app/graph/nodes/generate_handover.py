"""Handover generate node — structured 4-section answer (Dajung.md §8.15.5).

인수인계 생성 노드 — 4섹션 구조화 답변 (Dajung.md §8.15.5).
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.graph.history import prepend_history
from api.app.graph.nodes.fx_context import prepend_fx_block
from api.app.graph.nodes.kg_expand import prepend_kg_block
from api.app.graph.state import State
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    answer_system_blocks,
)
from api.app.llm.chat_backend import answer_model, complete
from api.app.rag.answer import (
    answer_reminder,
    build_context,
    handover_format_for,
    hint_line,
    prepend_borderline_note,
    roster_reminder,
    semester_line,
    today_line,
)

_NO_SOURCE_ANSWER = (
    "인수인계 관련 자료를 찾지 못했습니다. 인덱싱된 자료가 있는지 `dajung stats`로 확인하세요."
)


def generate_handover(state: State) -> dict[str, Any]:
    """Sonnet-fixed structured synthesis across handover documents.

    인수인계 문서군을 Sonnet 고정으로 구조화 종합한다.
    """
    assert "reranked" in state and "query" in state
    reranked = state["reranked"]
    if not reranked:
        return {"answer": _NO_SOURCE_ANSWER, "model_used": "none"}

    # Retrieval keeps every semester, and each source carries its own (학기: …). The
    # closing semester line tells the model which semesters "이번 학기" and "지난 학기"
    # mean (운하 2027-01-02: the router no longer extracts hints; measured on four
    # questions, the line kept the semester and the role line changed nothing).
    # 검색은 모든 학기를 남기고, 자료마다 (학기: …)가 붙어 있다. 끝의 학기 줄이 "이번
    # 학기"와 "지난 학기"가 어느 학기인지 모델에 알려 준다 (운하 2027-01-02: 라우터는
    # 더 이상 힌트를 뽑지 않는다. 네 질문으로 재 보니 학기는 이 줄로 유지됐고 직책
    # 줄은 답을 바꾸지 않았다).
    # Order: rate block, term notes, then the 자료 material (design §9.1).
    # 순서: 환율 블록, 용어 메모, 그다음 자료 (설계 §9.1).
    material = prepend_fx_block(
        prepend_kg_block(
            prepend_borderline_note(
                f"자료:\n{build_context(reranked)}", state.get("rerank_borderline")
            ),
            state.get("kg_block"),
        ),
        state.get("fx_block"),
    )
    form = handover_format_for(state["query"])
    hint = hint_line(state.get("answer_hint"))
    question = f"질문: {state['query']}{hint}"
    roster_line = roster_reminder(reranked)
    reminder = answer_reminder(
        state.get("question") or state["query"], has_roster=roster_line is not None
    )
    body = f"{question}\n\n{material}\n\n{reminder}\n{today_line()}\n{semester_line()}"
    if roster_line:
        body = f"{body}\n{roster_line}"
    user_text = f"{form}\n\n{body}" if form else body
    model = answer_model(settings.model_sonnet, state.get("answer_backend"))
    try:
        answer = complete(
            model=model,
            system_blocks=answer_system_blocks(state.get("user_memory")),
            user_text=prepend_history(user_text, state.get("history", [])),
            max_tokens=settings.max_tokens_generate,
            effort=settings.sonnet_effort_complex,
            backend=state.get("answer_backend"),
        )
    except ModelRefusalError:
        answer = REFUSAL_ANSWER
    return {"answer": answer, "model_used": model}
