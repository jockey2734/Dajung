"""LangGraph state and route definitions for MVP1 (Dajung.md §8.13).

MVP1용 LangGraph 상태·라우트 정의 (Dajung.md §8.13).
"""

from __future__ import annotations

from enum import StrEnum
from typing import Any, Literal, TypedDict

from api.app.core.config import AnswerBackend


class Route(StrEnum):
    """MVP1 router outcomes (ADR-012). budget/inventory arrive in MVP2/3.

    MVP1 라우터 결과 (ADR-012). budget/inventory는 MVP2/3에서 추가.
    """

    KNOWLEDGE_QUERY = "knowledge_query"
    HANDOVER_QUERY = "handover_query"
    UNCLEAR = "unclear"
    # Asks for the answer as a file (운하 2027-01-01).
    # 답을 파일로 달라는 요청 (운하 2027-01-01).
    CREATE_REQUEST = "create_request"
    # Answered from the web: the club material could not hold the answer
    # (운하 2027-01-02).
    # 웹에서 답한다: 동아리 자료에는 답이 있을 수 없는 질문 (운하 2027-01-02).
    WEB_QUERY = "web_query"
    # A greeting, thanks or small talk, answered without a search (운하 2027-01-02).
    # 인사·감사·잡담. 검색 없이 답한다 (운하 2027-01-02).
    CHAT = "chat"


class State(TypedDict, total=False):
    query: str
    # The user's question alone — `query` may carry appended <attachment> blocks
    # (webapp-spec S30 2nd correction 12). Absent on CLI turns, where query is the question.
    # 사용자 질문 원문만 — `query`에는 <attachment> 블록이 붙을 수 있다
    # (webapp-spec S30 2차 정정 12). CLI 턴에는 없으며 그땐 query가 곧 질문이다.
    question: str
    user: dict[str, str]
    route: Route
    # The route the user picked for this turn (chat route selector, the web and plain
    # offer buttons, CLI --route); None lets the router decide. Set on every chat turn:
    # the session's checkpoint keeps `route` from the last turn, so the router never
    # reads `route` itself.
    # 사용자가 이번 턴에 고른 라우트(채팅 라우트 선택, 웹·일반 답 제안 버튼, CLI
    # --route). None이면 라우터가 정한다. 채팅은 매 턴 넣는다: 세션 체크포인트가 직전
    # 턴의 `route`를 보존하므로 라우터는 `route` 자체를 읽지 않는다.
    forced_route: Route | None
    # Who writes this turn's answer (paid fallback, ADR-033) — set on every chat turn by
    # the route; absent or None = the configured backend (CLI turns).
    # 이번 턴의 답을 누가 쓰는가 (유료 대체, ADR-033) — 채팅 라우트가 매 턴 넣는다.
    # 없거나 None이면 설정된 백엔드 (CLI 턴).
    answer_backend: AnswerBackend | None
    user_memory: str | None
    history: list[dict[str, str]]
    candidates: list[dict[str, Any]]
    reranked: list[dict[str, Any]]
    retries: int
    # Explicit next-node decision written by rerank_node (Dajung.md §8.15.3).
    # rerank_node가 기록하는 명시적 다음 노드 결정 (Dajung.md §8.15.3).
    route_after: str
    answer: str
    model_used: str
    citations: list[dict[str, Any]]
    offer: Literal["web_search"]
    # Written by web_search on every web turn (운하 2027-01-02): what the search gave
    # ("found", "none", "failed"; None = no search keys, so Anthropic's own search
    # answers), and the material for the answer — title, url, text, date, and `read`
    # (the page was read; otherwise the text is the search summary).
    # web_search가 웹 턴마다 쓴다 (운하 2027-01-02): 검색이 준 것("found", "none",
    # "failed". None이면 검색 키가 없어 Anthropic의 검색이 답한다)과 답의 자료 — 제목,
    # 주소, 글, 날짜, 그리고 `read`(페이지를 읽었는지. 아니면 글은 검색 요약이다).
    web_outcome: str | None
    web_material: list[dict[str, Any]]
    # Finished exchange-rate prompt block from fx_context (webapp-spec S30) — never raw numbers.
    # fx_context가 완성한 환율 프롬프트 블록 (webapp-spec S30) — 숫자를 따로 담지 않는다.
    fx_block: str | None
    # Question plus other-name words from kg_expand (ADR-031); None = search with query.
    # kg_expand가 만든 질문 + 다른 이름 단어 (ADR-031). None이면 query로 검색한다.
    # Search only — rerank scores the bare question (measured: the added words hurt it).
    # 검색 전용 — 리랭크는 원 질문으로 점수를 매긴다 (실측: 더한 단어가 해롭다).
    search_query: str | None
    # A follow-up rewritten as a standalone question for the second retry (graph/condense),
    # when the message and "earlier question + message" both scored low; the router clears
    # it every turn.
    # 메시지와 "앞 질문 + 메시지"가 모두 낮게 나왔을 때 두 번째 재시도용으로 다시 쓴 독립
    # 질문 (graph/condense). 라우터가 매 턴 비운다.
    standalone_query: str | None
    # A follow-up message plus the question it follows, set by rerank_node for its one
    # retry (graph/followup.py). Searched and reranked in place of the message; the router
    # clears it every turn.
    # 후속 메시지 + 그 앞 질문. rerank_node가 한 번의 재시도용으로 기록한다
    # (graph/followup.py). 메시지 대신 검색·리랭크하며, 라우터가 매 턴 지운다.
    followup_query: str | None
    # The follow-up as a standalone question, shown to the answer model under the
    # question when a follow-up retry found the material (rerank node; eval F-01,
    # 2026-12-18). The router clears it every turn.
    # 후속 질문을 독립 질문으로 다시 쓴 것. 후속 재시도로 자료를 찾았을 때 답변 모델에게
    # 질문 아래에 보여 준다 (리랭크 노드, 평가 F-01, 2026-12-18). 라우터가 매 턴 지운다.
    answer_hint: str | None
    # Finished term-note prompt block from kg_expand — list words and notes only.
    # kg_expand가 완성한 용어 메모 프롬프트 블록 — 목록 단어와 메모만.
    kg_block: str | None
    # Top rerank score cleared the floor but not the confident line — generation adds
    # a caution note (rerank node writes it on every pass).
    # 리랭크 1위가 하한은 넘었지만 확신선 미만 — 생성이 주의 문구를 붙인다 (리랭크 노드가
    # 매번 기록한다).
    rerank_borderline: bool
    # True when file_list answered a "which files" question from metadata (plan J);
    # written every turn.
    # file_list가 '어떤 파일' 질문을 메타데이터로 답했으면 True (계획 J). 매 턴 쓴다.
    file_list_hit: bool
    # A create request (운하 2027-01-01): the format the message named ("docx", "pdf",
    # or None), and whether it asks to change the file made earlier in this chat. The
    # router writes both every turn.
    # 제작 요청 (운하 2027-01-01): 메시지가 가리킨 형식("docx", "pdf", 없으면 None)과,
    # 이 대화에서 앞서 만든 파일을 고쳐 달라는 요청인지. 라우터가 매 턴 둘 다 쓴다.
    file_format: str | None
    revise: bool
    # The file made most recently in this chat, for a change request: id, title,
    # version, markdown, references, and `fresh` (it was the last answer). The chat
    # route sets it every turn; None when there is none.
    # 이 대화에서 가장 최근에 만든 파일. 고쳐 달라는 요청에 쓴다: id, 제목, 버전, 본문,
    # 참고 자료, 그리고 `fresh`(바로 앞 답이었는지). 채팅 라우트가 매 턴 넣고, 없으면
    # None.
    previous_document: dict[str, Any] | None
    # Written by generate_document: whether a document body came out, and whether it
    # had material to draw on.
    # generate_document가 쓴다: 문서 본문이 나왔는지, 참고할 자료가 있었는지.
    document: bool
    document_grounded: bool
