"""Router node — one route per message from the local model (Dajung.md §8.14).

라우터 노드 — 로컬 모델이 메시지마다 라우트 하나를 낸다 (Dajung.md §8.14).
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

from api.app.core.clock import now_kst
from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.core.roles import MEMBER
from api.app.graph.followup import followup_search_text
from api.app.graph.history import latest_user_question
from api.app.graph.state import Route, State
from api.app.llm import local_llm
from api.app.llm.chat_backend import web_open_to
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
# The rules are the system message and the question is the user message, so the rules
# are read once and reused between calls. The reply is one key (운하 2027-01-02: the
# shortest prompt that got all 64 measured questions right; hints and file_format are
# no longer asked of the model). Every message is placed here, greetings too: there
# is no list of phrases that skips the model (운하 2027-01-02).
# 규칙은 system 메시지, 질문은 user 메시지라서 규칙은 한 번 읽고 호출 사이에 다시
# 쓴다. 응답은 키 하나다 (운하 2027-01-02: 측정한 64문항을 전부 맞힌 것 가운데 가장
# 짧은 프롬프트. 힌트와 file_format은 모델에게 더 묻지 않는다). 인사말을 포함해 모든
# 메시지를 여기서 분류한다: 모델을 건너뛰는 문구 목록은 없다 (운하 2027-01-02).
ROUTER_SYSTEM = """다음 사용자 질문을 분류하세요.
JSON 한 줄로 응답: {"route": "..."}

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
  (예: "표 하나 추가해서 다시").
- web_query: 동아리 자료에는 답이 있을 수 없고 인터넷에서 찾아야 하는 질문.
  뉴스·최근 소식, 올해 대회나 행사 결과, 지금 가격·시세, 특정 가게·제품 정보,
  출처나 링크를 달라는 말
  (예: "올해 월드 바리스타 챔피언십 우승자", "요즘 게이샤 생두 가격").
  차·커피 일반 지식은 knowledge_query. 다정, 동아리, 회비, 집행부, 부원,
  동아리 일정·규칙을 묻는 말은 해당 없음
- chat: 인사, 감사, 맞장구, 잡담, 다정 AI 자신에 대한 말처럼 찾아볼 자료가 없는 말
  (예: "안녕", "고마워", "너는 누구야", "오늘 좀 피곤하다")
- unclear: 위 다섯 다 확신 없음
"""
# The reply is held to this schema. The model never sees it, so what each route means
# stays in ROUTER_SYSTEM.
# 응답은 이 스키마로 강제한다. 모델은 스키마를 보지 못하므로 라우트의 뜻은
# ROUTER_SYSTEM에 둔다.
ROUTER_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"route": {"type": "string", "enum": [route.value for route in Route]}},
    "required": ["route"],
    "additionalProperties": False,
}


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


def router_user_message(query: str, previous_question_line: str, current: datetime) -> str:
    """The user message of one router call: today, what came before, the question.

    라우터 호출 1회의 user 메시지: 오늘 날짜, 앞에 온 것, 질문.
    """
    today = f"{current.year}년 {current.month}월 {current.day}일"
    return f"현재: {today}\n{previous_question_line}질문: {query}"


async def _classify(query: str, previous_question_line: str, current: datetime) -> Route:
    """One router call: the route the model gave for `query`.

    라우터 호출 1회: 모델이 `query`에 낸 라우트.
    """
    async with _gpu_lock:
        raw = await asyncio.wait_for(
            local_llm.chat(
                messages=[
                    {"role": "system", "content": ROUTER_SYSTEM},
                    {
                        "role": "user",
                        "content": router_user_message(query, previous_question_line, current),
                    },
                ],
                json_schema=ROUTER_SCHEMA,
                temperature=0.0,
            ),
            timeout=settings.router_timeout_s,
        )
    return _to_route(parse_router_json(raw).get("route"))


async def router_node(state: State) -> dict[str, Any]:
    """Pick this turn's route. Every turn starts here.

    이번 턴의 라우트를 정한다. 모든 턴이 여기서 시작한다.
    """
    assert "query" in state
    query = state["query"]

    # A route picked for this turn (chat selector, the web/plain offer buttons, CLI
    # --route) skips the model (§8.2). Only forced_route counts: `route` is the last
    # turn's, kept by the session checkpoint (live 2026-12-06: one handover answer
    # forced the next 7 turns).
    # 이번 턴에 고른 라우트(채팅 선택, 웹·일반 답 제안 버튼, CLI --route)면 모델을
    # 건너뛴다 (§8.2). forced_route만 본다: `route`는 세션 체크포인트가 보존한 직전 턴
    # 값이다(2026-12-06 실측: 인수인계 답 한 번이 이어진 7턴을 강제).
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

    try:
        current = now_kst()
        history = state.get("history", [])
        previous_question = latest_user_question(history)
        previous_question_line = (
            f"직전 질문: {previous_question}\n" if previous_question is not None else ""
        )
        if fresh_document is not None:
            previous_question_line += f"직전 답: 문서 '{fresh_document['title']}' 파일을 만들었음\n"
        route = await _classify(query, previous_question_line, current)
        # A follow-up the model cannot place ("더 자세히 얘기해볼래") is asked once more as
        # "earlier question + message" (live 2026-12-06: 2/2 routed; plan L (b)).
        # 모델이 못 정한 후속("더 자세히 얘기해볼래")은 "앞 질문 + 메시지"로 한 번 더
        # 묻는다 (2026-12-06 실측 2/2 라우트, L (b)).
        combined = followup_search_text(query, history) if route == Route.UNCLEAR else None
        if combined is not None:
            asked_again = True
            route = await _classify(combined, "", current)
    except Exception as exc:
        backend = "keyword"
        route = keyword_route(question)
        log.warning("router fallback to keyword", error=str(exc))

    # Every message gets an answer: what stays unclear is searched as a knowledge question
    # instead of asking again (owner decision 2026-12-06, plan L (c)).
    # 모든 말에 답한다: 끝까지 unclear면 되묻지 않고 지식 질문으로 검색한다
    # (운하 결정 2026-12-06, L (c)).
    was_unclear = route == Route.UNCLEAR
    if was_unclear:
        route = Route.KNOWLEDGE_QUERY

    # A web question goes to the web only where this asker has web search. Elsewhere it
    # is searched in the club material, which is what happened before the route existed
    # (운하 2027-01-02).
    # 웹 질문은 이 사람이 웹 검색을 쓸 수 있을 때만 웹으로 간다. 그 밖에는 동아리
    # 자료에서 검색한다. 이 라우트가 생기기 전과 같은 동작이다 (운하 2027-01-02).
    web_closed = route == Route.WEB_QUERY and not web_open_to(state.get("user"))
    if web_closed:
        route = Route.KNOWLEDGE_QUERY

    # A normal member has no handover search (ADR-034). A handover result, from the
    # model or from the keyword rule, is searched as a knowledge question
    # (운하 2027-01-01: members pass the router too).
    # 일반 부원에게는 인수인계 검색이 없다 (ADR-034). 모델이 냈든 키워드 규칙이 냈든
    # 인수인계 결과는 지식 질문으로 검색한다 (운하 2027-01-01: 부원도 라우터를 지난다).
    member_clamped = route == Route.HANDOVER_QUERY and state.get("user", {}).get("role") == MEMBER
    if member_clamped:
        route = Route.KNOWLEDGE_QUERY

    # A create request names a file, or follows a file made in the last answer;
    # anything else is searched as a knowledge question (운하 2027-01-01: "공지
    # 써줘" stays a chat answer). The format is the one the message names (운하
    # 2027-01-02: the model is not asked for it). It changes the earlier file when
    # it says so, or names no file.
    # 제작 요청은 파일을 가리키거나, 바로 앞 답에서 만든 파일에 이어지는 말이다. 그
    # 밖에는 지식 질문으로 검색한다 (운하 2027-01-01: "공지 써줘"는 채팅 답으로
    # 남는다). 형식은 메시지에 적힌 것이다 (운하 2027-01-02: 모델에게 묻지 않는다).
    # 고쳐 달라는 말이 있거나 파일을 가리키지 않으면 앞 파일을 고치는 요청이다.
    if route == Route.CREATE_REQUEST and not (names_a_file(question) or fresh_document):
        route = Route.KNOWLEDGE_QUERY
    file_format: str | None = None
    revise = False
    if route == Route.CREATE_REQUEST:
        file_format = file_format_of(question)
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
        web_closed=web_closed,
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
    }
