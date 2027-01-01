"""Router node — 3-way classification via the local model (Dajung.md §8.14).

라우터 노드 — 로컬 모델 3분류 (Dajung.md §8.14).
Fallback ladder: JSON parse retry → keyword heuristic on any model failure.
폴백 사다리: JSON 파싱 재시도 → 모델 실패 시 키워드 휴리스틱.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from datetime import datetime
from typing import Any

from api.app.core.clock import now_kst, previous_semester_label, semester_label
from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.core.roles import MEMBER
from api.app.graph.followup import followup_search_text
from api.app.graph.history import latest_user_question
from api.app.graph.state import Route, State
from api.app.llm import local_llm
from api.app.rag.file_request import (
    asks_to_change,
    file_format_of,
    keyword_create,
    names_a_file,
)

log = get_logger(__name__)

# One request at a time on the single 8GB GPU (ARCHITECTURE.md §7).
# 단일 8GB GPU라 한 번에 한 요청만 (ARCHITECTURE.md §7).
_gpu_lock = asyncio.Lock()

_JSON_BLOB = re.compile(r"\{.*\}", re.DOTALL)
_HANDOVER_HINT = re.compile(r"인수인계|물려받|신임|처음 맡")
ROUTER_PROMPT = """다음 사용자 질문을 분류하고, 인수인계 질문이면 힌트를 추출하세요.
JSON 형식으로 응답:
{{"route": "knowledge_query" | "handover_query" | "create_request" | "unclear",
 "file_format": null | "docx" | "pdf",
 "role_hint": null | "president" | "treasurer" | "seminar_lead" | "general",
 "semester_hint": null | "YYYY-N",
 "topic_hint": null | "recruitment" | "budget" | "seminar" | "inventory" | "union_document"}}

라우트:
- knowledge_query: 차/커피 지식, 우리는 법, 장비 사용법, 운영 규칙,
  체크리스트 위치, 과거 문서 내용 질의, 사람·직책·명단·연락처 같은 사실 조회
  (예: "지금 운영진 누구야", "27년 임원 명단") (기본값)
- handover_query: 새로 맡은 직책에서 할 일·준비·절차를 여러 문서로 종합해 묻는 질문
  (예: "물려받았는데", "신임 회장/총무가 할 일", "학기 초에 뭐부터")
- create_request: 답을 파일로 만들어 달라는 요청. "워드로", "PDF로", "파일로",
  "문서로"처럼 파일을 가리키는 말이 있을 때만
  (예: "신입 부원 안내문 워드로 만들어줘", "위 내용을 PDF로 정리해줘").
  "공지 써줘"처럼 파일을 말하지 않으면 해당 없음.
  직전 답이 만든 문서이고 그 문서를 고쳐 달라는 말이면 파일을 말하지 않아도 해당
  (예: "표 하나 추가해서 다시"). file_format에는 질문이 가리킨 형식을 넣음
- unclear: 위 셋 다 확신 없음

현재: {today} (학기 {semester})
"이번 학기"는 {semester}, "지난 학기"는 {previous_semester}입니다.
질문에 나오면 이 값을 semester_hint에 그대로 넣으세요.

{previous_question_line}질문: {query}
"""


def parse_router_json(raw: str) -> dict[str, Any]:
    """Parse the router JSON; salvage the first {...} blob; else defaults.

    라우터 JSON 파싱. 첫 {...} 블록 구제 시도, 실패 시 기본값.
    """
    for candidate in (raw, *(m.group(0) for m in [_JSON_BLOB.search(raw)] if m)):
        try:
            data = json.loads(candidate)
            if isinstance(data, dict):
                return data
        except json.JSONDecodeError:
            continue
    log.warning("router json unparseable, defaulting to knowledge_query")
    return {}


def keyword_route(question: str) -> Route:
    """Offline fallback when the local model is down (Dajung.md §8.14).

    로컬 모델 다운 시 오프라인 폴백 (Dajung.md §8.14).
    """
    if keyword_create(question):
        return Route.CREATE_REQUEST
    return Route.HANDOVER_QUERY if _HANDOVER_HINT.search(question) else Route.KNOWLEDGE_QUERY


def _to_route(value: object) -> Route:
    try:
        return Route(str(value))
    except ValueError:
        return Route.KNOWLEDGE_QUERY


async def _classify(query: str, previous_question_line: str, current: datetime) -> dict[str, Any]:
    """One router call: the model's JSON for `query`, parsed.

    라우터 호출 1회: `query`에 대한 모델 JSON을 파싱해 돌려준다.
    """
    async with _gpu_lock:
        raw = await asyncio.wait_for(
            local_llm.chat(
                messages=[
                    {
                        "role": "user",
                        "content": ROUTER_PROMPT.format(
                            query=query,
                            previous_question_line=previous_question_line,
                            today=f"{current.year}년 {current.month}월 {current.day}일",
                            semester=semester_label(current),
                            # The code supplies the previous semester; the model only copies it.
                            # 직전 학기는 코드가 주고 모델은 옮겨 쓰기만 한다.
                            previous_semester=previous_semester_label(current),
                        ),
                    }
                ],
                json_mode=True,
                temperature=0.0,
            ),
            timeout=settings.router_timeout_s,
        )
    return parse_router_json(raw)


async def router_node(state: State) -> dict[str, Any]:
    """Classify the query and extract handover hints.

    질문을 분류하고 인수인계 힌트를 추출한다.
    """
    assert "query" in state
    query = state["query"]

    # A route picked for this turn (chat selector, CLI --route) skips the model (§8.2). Only
    # forced_route counts: `route` is the last turn's, kept by the session checkpoint
    # (live 2026-12-06: one handover answer forced the next 7 turns). Hints are cleared
    # for the same reason.
    # 이번 턴에 고른 라우트(채팅 선택, CLI --route)면 모델을 건너뛴다 (§8.2).
    # forced_route만 본다: `route`는 세션 체크포인트가 보존한 직전 턴 값이다(2026-12-06
    # 실측: 인수인계 답 한 번이 이어진 7턴을 강제). 같은 이유로 힌트도 비운다.
    forced = state.get("forced_route")
    if forced is not None:
        log.info("router", route=str(forced), backend="forced", latency_ms=0)
        return {
            "route": forced,
            "retries": 0,
            "followup_query": None,
            "standalone_query": None,
            "answer_hint": None,
            "file_format": None,
            "revise": False,
            "role_hint": None,
            "semester_hint": None,
            "topic_hint": None,
        }
    started = time.monotonic()
    backend = "local"
    asked_again = False
    # The rules read the person's own words: `query` may carry attachment text.
    # 규칙은 사용자가 쓴 말만 읽는다: `query`에는 첨부 글이 붙을 수 있다.
    question = state.get("question") or query
    previous_document = state.get("previous_document")
    # A file made in the last answer: the router is told, so "표 하나 추가해서
    # 다시" reads as a change to it (운하 2027-01-01).
    # 바로 앞 답에서 만든 파일: 라우터에게 알려, "표 하나 추가해서 다시"를 그 파일을
    # 고치는 말로 읽게 한다 (운하 2027-01-01).
    fresh_document = (
        previous_document if previous_document and previous_document.get("fresh") else None
    )
    model_format: object = None

    try:
        current = now_kst()
        history = state.get("history", [])
        previous_question = latest_user_question(history)
        previous_question_line = (
            f"직전 질문: {previous_question}\n" if previous_question is not None else ""
        )
        if fresh_document is not None:
            previous_question_line += f"직전 답: 문서 '{fresh_document['title']}' 파일을 만들었음\n"
        data = await _classify(query, previous_question_line, current)
        route = _to_route(data.get("route"))
        # A follow-up the model cannot place ("더 자세히 얘기해볼래") is asked once more as
        # "earlier question + message" (live 2026-12-06: 2/2 routed; plan L (b)).
        # 모델이 못 정한 후속("더 자세히 얘기해볼래")은 "앞 질문 + 메시지"로 한 번 더
        # 묻는다 (2026-12-06 실측 2/2 라우트, L (b)).
        combined = followup_search_text(query, history) if route == Route.UNCLEAR else None
        if combined is not None:
            asked_again = True
            data = await _classify(combined, "", current)
            route = _to_route(data.get("route"))
        hints = {
            "role_hint": data.get("role_hint"),
            "semester_hint": data.get("semester_hint"),
            "topic_hint": data.get("topic_hint"),
        }
        model_format = data.get("file_format")
    except Exception as exc:
        backend = "keyword"
        route = keyword_route(question)
        hints = {"role_hint": None, "semester_hint": None, "topic_hint": None}
        log.warning("router fallback to keyword", error=str(exc))

    # Every message gets an answer: what stays unclear is searched as a knowledge question
    # instead of asking again (owner decision 2026-12-06, plan L (c)).
    # 모든 말에 답한다: 끝까지 unclear면 되묻지 않고 지식 질문으로 검색한다
    # (운하 결정 2026-12-06, L (c)).
    was_unclear = route == Route.UNCLEAR
    if was_unclear:
        route = Route.KNOWLEDGE_QUERY

    # A normal member has no handover search (ADR-034). A handover result, from the
    # model or from the keyword rule, is searched as a knowledge question, and its
    # hints are dropped (운하 2027-01-01: members pass the router too).
    # 일반 부원에게는 인수인계 검색이 없다 (ADR-034). 모델이 냈든 키워드 규칙이 냈든
    # 인수인계 결과는 지식 질문으로 검색하고 힌트는 버린다 (운하 2027-01-01: 부원도
    # 라우터를 지난다).
    member_clamped = route == Route.HANDOVER_QUERY and state.get("user", {}).get("role") == MEMBER
    if member_clamped:
        route = Route.KNOWLEDGE_QUERY
        hints = {"role_hint": None, "semester_hint": None, "topic_hint": None}

    # A create request names a file, or follows a file made in the last answer;
    # anything else is searched as a knowledge question (운하 2027-01-01: "공지
    # 써줘" stays a chat answer). The format named in the message comes before the
    # model's. It changes the earlier file when it says so, or names no file.
    # 제작 요청은 파일을 가리키거나, 바로 앞 답에서 만든 파일에 이어지는 말이다. 그
    # 밖에는 지식 질문으로 검색한다 (운하 2027-01-01: "공지 써줘"는 채팅 답으로
    # 남는다). 형식은 메시지에 적힌 것이 모델이 낸 것보다 먼저다. 고쳐 달라는 말이
    # 있거나 파일을 가리키지 않으면 앞 파일을 고치는 요청이다.
    if route == Route.CREATE_REQUEST and not (names_a_file(question) or fresh_document):
        route = Route.KNOWLEDGE_QUERY
    file_format: str | None = None
    revise = False
    if route == Route.CREATE_REQUEST:
        hints = {"role_hint": None, "semester_hint": None, "topic_hint": None}
        file_format = file_format_of(question) or (
            str(model_format) if model_format in ("docx", "pdf") else None
        )
        revise = previous_document is not None and (
            asks_to_change(question) or not names_a_file(question)
        )

    # Latency/backend logging feeds the API-fallback decision (Dajung.md §8.14-a).
    # latency·backend 로그가 API 폴백 활성화 판단의 데이터다 (Dajung.md §8.14-a).
    log.info(
        "router",
        route=str(route),
        backend=backend,
        asked_again=asked_again,
        was_unclear=was_unclear,
        member_clamped=member_clamped,
        latency_ms=int((time.monotonic() - started) * 1000),
    )
    return {
        "route": route,
        "retries": 0,
        "followup_query": None,
        "standalone_query": None,
        "answer_hint": None,
        "file_format": file_format,
        "revise": revise,
        **hints,
    }
