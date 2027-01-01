"""MVP1 graph assembly (Dajung.md §8.16, system-design §9.2).

MVP1 그래프 조립 (Dajung.md §8.16, system-design §9.2).
Cite node joins in feat/ag-cite; until then generate → END.
cite 노드는 feat/ag-cite에서 합류. 그 전까지 generate → END.
"""

from __future__ import annotations

from typing import Any

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, StateGraph

from api.app.graph.nodes.cite import cite_node
from api.app.graph.nodes.clarify import clarify_node
from api.app.graph.nodes.club_basics import club_basics_node
from api.app.graph.nodes.file_list import file_list_node, route_after_file_list
from api.app.graph.nodes.fx_context import fx_context_node
from api.app.graph.nodes.generate import generate_node
from api.app.graph.nodes.generate_document import generate_document_node
from api.app.graph.nodes.generate_handover import generate_handover
from api.app.graph.nodes.kg_expand import kg_expand_node
from api.app.graph.nodes.offer_web import offer_web_node
from api.app.graph.nodes.permission import permission_node
from api.app.graph.nodes.plain_generate import plain_generate_node
from api.app.graph.nodes.rerank import rerank_node, route_after_rerank
from api.app.graph.nodes.retrieve_handover import retrieve_handover
from api.app.graph.nodes.retrieve_knowledge import retrieve_knowledge
from api.app.graph.nodes.router import router_node
from api.app.graph.nodes.web_generate import web_generate_node
from api.app.graph.nodes.web_search import web_search_node
from api.app.graph.state import Route, State

_APP: Any = None


def build_graph() -> Any:
    """Assemble and compile the MVP1 graph.

    MVP1 그래프를 조립·컴파일한다.
    """
    graph = StateGraph(State)

    graph.add_node("router", router_node)
    graph.add_node("retrieve_knowledge", retrieve_knowledge)
    graph.add_node("retrieve_handover", retrieve_handover)
    graph.add_node("permission", permission_node)
    graph.add_node("rerank", rerank_node)
    graph.add_node("generate", generate_node)
    graph.add_node("generate_handover", generate_handover)
    graph.add_node("clarify", clarify_node)
    graph.add_node("cite", cite_node)
    graph.add_node("offer_web", offer_web_node)
    graph.add_node("web_search", web_search_node)
    graph.add_node("web_generate", web_generate_node)
    graph.add_node("plain_generate", plain_generate_node)
    graph.add_node("fx_context", fx_context_node)
    graph.add_node("club_basics", club_basics_node)
    graph.add_node("kg_expand", kg_expand_node)
    graph.add_node("file_list", file_list_node)
    graph.add_node("generate_document", generate_document_node)

    # Every turn starts at the router: a greeting and the offer buttons too
    # (운하 2027-01-02).
    # 모든 턴이 라우터에서 시작한다: 인사말과 제안 버튼도 그렇다 (운하 2027-01-02).
    graph.set_entry_point("router")
    # RAG routes widen the search with other names first (ADR-031); unclear does not search.
    # RAG 라우트는 먼저 다른 이름으로 검색을 넓힌다 (ADR-031). unclear는 검색하지 않는다.
    graph.add_conditional_edges(
        "router",
        lambda s: s["route"],
        {
            Route.KNOWLEDGE_QUERY: "file_list",
            Route.HANDOVER_QUERY: "file_list",
            # A create request takes the same way; file_list hands it on to the
            # search (운하 2027-01-01).
            # 제작 요청도 같은 길로 간다. file_list는 그대로 검색으로 넘긴다
            # (운하 2027-01-01).
            Route.CREATE_REQUEST: "file_list",
            # Neither searches the club material: a web question is searched on the
            # web first (운하 2027-01-02).
            # 둘 다 동아리 자료를 검색하지 않는다: 웹 질문은 먼저 웹에서 검색한다
            # (운하 2027-01-02).
            Route.WEB_QUERY: "web_search",
            Route.CHAT: "plain_generate",
            Route.UNCLEAR: "clarify",
        },
    )
    # "Which files are there" is answered from metadata before search (plan J).
    # '어떤 파일이 있나'는 검색 전에 메타데이터로 답한다 (계획 J).
    graph.add_conditional_edges(
        "file_list", route_after_file_list, {"cite": "cite", "kg_expand": "kg_expand"}
    )
    graph.add_conditional_edges(
        "kg_expand",
        lambda s: s["route"],
        {
            Route.KNOWLEDGE_QUERY: "retrieve_knowledge",
            Route.HANDOVER_QUERY: "retrieve_handover",
            Route.CREATE_REQUEST: "retrieve_knowledge",
        },
    )

    graph.add_edge("retrieve_knowledge", "permission")
    graph.add_edge("retrieve_handover", "permission")
    graph.add_edge("permission", "rerank")

    # Generate paths pass through fx_context first; retry and offer_web do not
    # (no material means no use for a rate). route_after is rerank's own decision.
    # 생성 경로는 fx_context를 먼저 거치고, 재시도·offer_web은 거치지 않는다
    # (자료가 없으면 환율도 쓸모없다). route_after는 rerank가 내린 결정 그대로다.
    graph.add_conditional_edges(
        "rerank",
        route_after_rerank,
        {
            "generate": "fx_context",
            "generate_handover": "fx_context",
            # A document is written from the found material, or from none.
            # 문서는 찾은 자료로 쓰거나, 자료 없이 쓴다.
            "generate_document": "generate_document",
            "retrieve_knowledge": "retrieve_knowledge",
            "retrieve_handover": "retrieve_handover",
            # Cut turns pass club_basics first: a question about the club is answered
            # from the club-basics note instead (ADR-040).
            # 컷 턴은 club_basics를 먼저 지난다: 동아리를 묻는 질문은 기본 정보 노트로
            # 답한다 (ADR-040).
            "offer_web": "club_basics",
        },
    )
    # Answers about the club itself get the club-basics note too (ADR-040).
    # 동아리 자체를 묻는 답에는 기본 정보 노트도 더한다 (ADR-040).
    graph.add_edge("fx_context", "club_basics")
    graph.add_conditional_edges(
        "club_basics",
        lambda s: s["route_after"],
        {
            "generate": "generate",
            "generate_handover": "generate_handover",
            "offer_web": "offer_web",
        },
    )

    graph.add_edge("generate", "cite")
    graph.add_edge("generate_handover", "cite")
    graph.add_edge("generate_document", "cite")
    graph.add_edge("cite", END)
    graph.add_edge("clarify", END)
    graph.add_edge("offer_web", END)
    graph.add_edge("web_search", "web_generate")
    graph.add_edge("web_generate", END)
    graph.add_edge("plain_generate", END)

    # PostgresSaver replaces MemorySaver in the serving phase (P3).
    # 서빙 단계(P3)에서 MemorySaver를 PostgresSaver로 교체한다.
    return graph.compile(checkpointer=MemorySaver())


def get_app() -> Any:
    """Module-level lazy singleton of the compiled graph.

    컴파일된 그래프의 모듈 레벨 지연 싱글턴.
    """
    global _APP
    if _APP is None:
        _APP = build_graph()
    return _APP
