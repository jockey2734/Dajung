"""The answer to a web question, written from public web material.

웹 질문의 답. 공개 웹 자료로 쓴다.
With the search keys set, the web_search node has already searched and read the
pages: this node answers from that material, on whichever backend writes this turn.
Without them it asks Anthropic's own web search, as before (운하 2027-01-02).
검색 키가 있으면 web_search 노드가 이미 검색하고 페이지를 읽었다: 이 노드는 그 자료로,
이번 턴의 답을 쓰는 백엔드에서 답한다. 키가 없으면 전처럼 Anthropic의 웹 검색에 묻는다
(운하 2027-01-02).
"""

from __future__ import annotations

import re
from typing import Any

from api.app.core.config import settings
from api.app.graph.history import prepend_history
from api.app.graph.state import State
from api.app.llm.anthropic_client import (
    REFUSAL_ANSWER,
    ModelRefusalError,
    complete_with_web_search,
    fallback_system_blocks,
    web_material_system_blocks,
)
from api.app.llm.chat_backend import answer_model, complete, web_search_available
from api.app.rag.answer import today_line

WEB_DISCLAIMER = "(웹 검색 결과 — 동아리 내부 자료 아님)"
WEB_OFF_MESSAGE = (
    "웹 검색은 지금 꺼져 있습니다 (로컬 모델 사용 중). 자료 검색이나 일반 모드를 이용해 주세요."
)
# Said as they are, with no model call: the search gave nothing, or did not run.
# 모델 호출 없이 그대로 말한다: 검색 결과가 없거나, 검색이 되지 않았다.
WEB_NONE_MESSAGE = "웹에서 관련 내용을 찾지 못했어요."
WEB_FAILED_MESSAGE = "웹 검색에 실패했어요. 잠시 뒤 다시 시도해 주세요."
# The source numbers the answer wrote, e.g. "[1]" or "[1, 3]".
# 답이 적은 자료 번호. 예: "[1]", "[1, 3]".
_MARK = re.compile(r"[ \t]*\[(\d+(?:\s*,\s*\d+)*)\]")


def material_block(material: list[dict[str, Any]]) -> str:
    """The web material as numbered prompt text: title, address, date, then the text.

    웹 자료를 번호 붙인 프롬프트 글로: 제목, 주소, 날짜, 그리고 본문.
    """
    parts = []
    for number, item in enumerate(material, start=1):
        where = f"{item['url']}, {item['date']}" if item.get("date") else item["url"]
        parts.append(f"[{number}] {item['title']} ({where})\n{item['text']}")
    return "\n\n".join(parts)


def _sources(answer: str, material: list[dict[str, Any]]) -> list[dict[str, str]]:
    """The material the answer named by number; if it named none, the pages that
    were read, and if none was read, all of it.

    답이 번호로 가리킨 자료. 가리킨 것이 없으면 읽은 페이지, 읽은 것도 없으면 전부.
    """
    named = {int(n) for group in _MARK.findall(answer) for n in re.findall(r"\d+", group)}
    used = [item for number, item in enumerate(material, start=1) if number in named]
    if not used:
        used = [item for item in material if item.get("read")] or material
    return [{"kind": "web", "title": item["title"], "url": item["url"]} for item in used]


def _from_material(state: State, material: list[dict[str, Any]]) -> dict[str, Any]:
    question = f"질문: {state['query']}\n{today_line()}\n\n웹 자료:\n{material_block(material)}"
    model = answer_model(settings.model_sonnet, state.get("answer_backend"))
    try:
        answer = complete(
            model=model,
            system_blocks=web_material_system_blocks(state.get("user_memory")),
            user_text=prepend_history(question, state.get("history", [])),
            max_tokens=settings.max_tokens_generate,
            effort=settings.sonnet_effort_other,
            backend=state.get("answer_backend"),
        )
    except ModelRefusalError:
        return {"answer": REFUSAL_ANSWER, "model_used": model, "citations": []}
    # The numbers pick the sources and are then taken out: the sources are listed
    # under the answer, as for every web answer.
    # 번호로 출처를 고른 다음 본문에서는 뺀다: 출처는 다른 웹 답처럼 답 아래에 나온다.
    body = _MARK.sub("", answer).strip()
    return {
        "answer": f"{WEB_DISCLAIMER}\n{body}" if body else WEB_DISCLAIMER,
        "model_used": model,
        "citations": _sources(answer, material),
    }


def _from_anthropic_search(state: State) -> dict[str, Any]:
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


def web_generate_node(state: State) -> dict[str, Any]:
    """Answer a web question from what the web search found.

    웹 검색이 찾은 것으로 웹 질문에 답한다.
    """
    assert "query" in state
    outcome = state.get("web_outcome")
    if outcome == "none":
        return {"answer": WEB_NONE_MESSAGE, "model_used": "none", "citations": []}
    if outcome == "failed":
        return {"answer": WEB_FAILED_MESSAGE, "model_used": "none", "citations": []}
    material = state.get("web_material") or []
    if outcome == "found" and material:
        return _from_material(state, material)
    # No search keys: Anthropic's server tool, which exists only on that backend.
    # 검색 키가 없다: Anthropic 서버 도구이며 그 백엔드에만 있다.
    if not web_search_available():
        return {"answer": WEB_OFF_MESSAGE, "model_used": "none", "citations": []}
    return _from_anthropic_search(state)
