"""Generate node — knowledge answers with citations (Dajung.md §8.15.4).

생성 노드 — 인용 포함 지식 답변 (Dajung.md §8.15.4).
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
    hint_line,
    pick_effort,
    pick_model,
    prepend_borderline_note,
    roster_reminder,
    today_line,
)

_NO_SOURCE_ANSWER = (
    "관련 자료를 찾지 못했습니다. 인덱싱된 자료가 있는지 `dajung stats`로 확인하세요."
)


def generate_node(state: State) -> dict[str, Any]:
    """Answer from reranked context only; honest empty-result message.

    리랭크된 자료만으로 답한다. 자료 없으면 정직하게 없다고 답한다.
    """
    assert "reranked" in state and "query" in state
    reranked = state["reranked"]
    if not reranked:
        return {"answer": _NO_SOURCE_ANSWER, "model_used": "none"}

    model = answer_model(
        pick_model("knowledge", state["query"], len(reranked)), state.get("answer_backend")
    )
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
    roster_line = roster_reminder(reranked)
    reminder = answer_reminder(
        state.get("question") or state["query"], has_roster=roster_line is not None
    )
    # A follow-up found through its earlier question carries the rewritten question.
    # 앞 질문 덕에 자료를 찾은 후속 질문에는 다시 쓴 질문이 붙는다.
    hint = hint_line(state.get("answer_hint"))
    user_text = f"질문: {state['query']}{hint}\n\n{material}\n\n{reminder}\n{today_line()}"
    if roster_line:
        user_text = f"{user_text}\n{roster_line}"
    try:
        answer = complete(
            model=model,
            system_blocks=answer_system_blocks(state.get("user_memory")),
            user_text=prepend_history(user_text, state.get("history", [])),
            max_tokens=settings.max_tokens_generate,
            effort=pick_effort(model),
            backend=state.get("answer_backend"),
        )
    except ModelRefusalError:
        answer = REFUSAL_ANSWER
    return {"answer": answer, "model_used": model}
