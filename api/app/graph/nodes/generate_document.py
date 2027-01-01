"""Generate-document node — the body of a file a person asked for (운하 2027-01-01).

문서 생성 노드 — 요청받은 파일의 본문 (운하 2027-01-01).

The model writes the document body only, as Markdown. The chat reply, the file, and
the list of sources at its end are made by code (jobs/answer_turn, created_files).
With no material found the document is written from the request and the earlier
conversation alone (운하 2027-01-01, plan choice 2-A).

모델은 문서 본문만 Markdown으로 쓴다. 채팅 답 글, 파일, 끝의 참고 자료 목록은 코드가
만든다 (jobs/answer_turn, created_files). 찾은 자료가 없으면 요청과 앞 대화만으로 쓴다
(운하 2027-01-01, 계획서 2-A).
"""

from __future__ import annotations

from typing import Any

from api.app.core.config import settings
from api.app.graph.history import prepend_history
from api.app.graph.state import State
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    answer_system_blocks,
)
from api.app.llm.chat_backend import answer_model, complete
from api.app.rag.answer import build_context, pick_effort, pick_model, today_line

DOCUMENT_RULES = (
    "지시: 요청한 문서의 본문만 Markdown으로 쓰세요.\n"
    "- 첫 줄은 `# 문서 제목` 한 줄이고, 제목은 짧게 씁니다.\n"
    '- 인사말이나 "문서를 만들었습니다" 같은 말은 쓰지 않습니다. 문서 내용만 씁니다.\n'
    "- 자료에서 가져온 내용에는 평소처럼 [n] 번호를 붙입니다.\n"
    "- 자료와 앞 대화에 없는 동아리 사실(이름, 날짜, 금액, 규칙)은 지어내지 않습니다. "
    '모르는 자리는 "(확인 필요)"라고 적습니다.\n'
    "- 참고 자료 목록은 쓰지 않습니다. 파일을 만들 때 따로 붙습니다."
)
NO_MATERIAL = "자료: 찾은 자료가 없습니다. 요청과 앞 대화에 있는 내용만으로 씁니다."
REVISE_RULE = (
    "아래 직전 문서를 요청대로 고쳐, 고친 문서 전체를 다시 씁니다. "
    "요청하지 않은 부분은 그대로 둡니다."
)
EMPTY_DOCUMENT = "문서를 쓰지 못했어요. 다시 요청해 주세요."


def document_prompt(state: State) -> str:
    """The user-side text for one document: request, earlier document, material, rules.

    문서 하나를 위한 사용자 쪽 글: 요청, 직전 문서, 자료, 지시.
    """
    reranked = state.get("reranked", [])
    parts = [f"요청: {state['query']}"]
    previous = state.get("previous_document") if state.get("revise") else None
    if previous:
        parts.append(f"{REVISE_RULE}\n직전 문서:\n{previous['markdown']}")
    parts.append(f"자료:\n{build_context(reranked)}" if reranked else NO_MATERIAL)
    parts.append(DOCUMENT_RULES)
    parts.append(today_line())
    return "\n\n".join(parts)


def generate_document_node(state: State) -> dict[str, Any]:
    """Write the document body; `document` tells the job whether there is one to save.

    문서 본문을 쓴다. `document`는 저장할 문서가 있는지를 작업에 알린다.
    """
    assert "query" in state
    reranked = state.get("reranked", [])
    model = answer_model(
        pick_model("knowledge", state["query"], len(reranked)), state.get("answer_backend")
    )
    grounded = bool(reranked)
    try:
        answer = complete(
            model=model,
            system_blocks=answer_system_blocks(state.get("user_memory")),
            user_text=prepend_history(document_prompt(state), state.get("history", [])),
            max_tokens=settings.max_tokens_generate,
            effort=pick_effort(model),
            backend=state.get("answer_backend"),
        )
    except ModelRefusalError:
        return {
            "answer": REFUSAL_ANSWER,
            "model_used": model,
            "document": False,
            "document_grounded": grounded,
        }
    if not answer.strip():
        return {
            "answer": EMPTY_DOCUMENT,
            "model_used": model,
            "document": False,
            "document_grounded": grounded,
        }
    return {
        "answer": answer,
        "model_used": model,
        "document": True,
        "document_grounded": grounded,
    }
