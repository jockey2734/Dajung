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
from api.app.core.weather import current_weather, weather_material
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
# A run of those numbers with what joins them, e.g. "[1], [2]" or "[1]~[4]": taken out
# whole. One at a time left the joiner behind, "10월 1일입니다,." (운하 2027-01-02).
# 그 번호들이 이어진 묶음과 잇는 글자. 예: "[1], [2]", "[1]~[4]". 통째로 뺀다. 하나씩
# 빼면 잇는 글자가 남았다, "10월 1일입니다,." (운하 2027-01-02).
_MARK_RUN = re.compile(rf"{_MARK.pattern}(?:[ \t]*[,~·\-–]{_MARK.pattern})*")
# The last line of the question, after the material. The system prompt carries the
# club's answer layout, and web answers followed it: "참고 자료" lines in 11 of 14,
# "## 바뀐 이력" in 4. This model follows the end of the user message over a system
# rule, as it did for small talk (운하 2027-01-02).
# 질문의 마지막 줄, 자료 뒤. system 프롬프트에 동아리 답의 구성이 있어 웹 답이 그것을
# 따랐다: "참고 자료" 줄 14개 중 11개, "## 바뀐 이력" 4개. 이 모델은 system 규칙보다
# 사용자 메시지의 끝을 따른다. 가벼운 말에서도 그랬다 (운하 2027-01-02).
WEB_ANSWER_HINT = (
    "(위 웹 자료만 근거로 질문에 답한다. 웹에서 찾은 글이지 동아리 문서가 아니다. "
    "물은 것에 대한 내용만 쓰고 끝낸다. 바뀐 이력, 참고 자료나 출처 목록, 학기 표기, "
    "운영진 확인 안내는 붙이지 않는다. 자료 번호는 문장 끝에만 적는다.)"
)


def _without_numbers(answer: str) -> str:
    """The answer with its source numbers taken out.

    자료 번호를 뺀 답.
    A last line that was a label and its numbers, "출처: [3], [6]", would be left as the
    bare label, so it goes with them.
    마지막 줄이 이름표와 번호뿐이면("출처: [3], [6]") 이름표만 남으므로 그 줄도 함께 뺀다.
    """
    lines = answer.strip().splitlines()
    if lines and _MARK.search(lines[-1]) and _MARK_RUN.sub("", lines[-1]).rstrip().endswith(":"):
        lines.pop()
    return _MARK_RUN.sub("", "\n".join(lines)).strip()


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
        # The weather reading is a source only when the answer names it.
        # 날씨 관측값은 답이 가리킬 때만 출처다.
        pages = [item for item in material if not item.get("observed")]
        used = [item for item in pages if item.get("read")] or pages
    return [{"kind": "web", "title": item["title"], "url": item["url"]} for item in used]


def _from_material(state: State, material: list[dict[str, Any]]) -> dict[str, Any]:
    # The 기상청 reading rides along as the last piece of material: "오늘 날씨 어때?" goes
    # to web search, and the pages it finds are news from other days (live 2027-01-02:
    # a January 1 article was given as today's weather) (운하 2027-01-02).
    # 기상청 관측값을 마지막 자료로 함께 싣는다: "오늘 날씨 어때?"는 웹 검색으로 가는데,
    # 찾은 글은 다른 날의 기사다 (2027-01-02 라이브: 1월 1일 기사를 오늘 날씨로 답했다)
    # (운하 2027-01-02).
    weather = current_weather()
    if weather is not None:
        material = [*material, weather_material(weather)]
    question = (
        f"질문: {state['query']}\n{today_line(semester=False)}\n\n"
        f"웹 자료:\n{material_block(material)}\n\n{WEB_ANSWER_HINT}"
    )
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
    body = _without_numbers(answer)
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
