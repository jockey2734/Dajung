"""A request for the answer as a file, through the graph (운하 2027-01-01).

답을 파일로 달라는 요청이 그래프를 지나는 길 (운하 2027-01-01).
Local model and search mocked, fully offline.
로컬 모델과 검색을 모킹해 완전 오프라인으로 돈다.
"""

from __future__ import annotations

from typing import Any, cast

import pytest

from api.app.core.config import settings
from api.app.graph import graph as graph_mod
from api.app.graph.nodes import file_list as file_list_mod
from api.app.graph.nodes import generate_document as document_mod
from api.app.graph.nodes import rerank as rerank_mod
from api.app.graph.nodes import router as router_mod
from api.app.graph.state import Route, State
from api.app.llm import local_llm
from api.app.llm.anthropic_client import REFUSAL_ANSWER, ModelRefusalError

_CREATE = '{"route": "create_request"}'
_PREVIOUS = {
    "id": "a" * 32,
    "title": "신입 부원 안내문",
    "version": 1,
    "markdown": "# 신입 부원 안내문\n\n앞 버전 본문입니다.",
    "references": [{"name": "신입 안내.md", "locator": "1쪽"}],
}


def _state(question: str, role: str = "staff", **extra: Any) -> State:
    return cast(
        State,
        {
            "query": question,
            "question": question,
            "user": {"id": "u", "email": "e", "role": role},
            **extra,
        },
    )


def _model_says(monkeypatch: pytest.MonkeyPatch, reply: str | Exception) -> list[str]:
    prompts: list[str] = []

    async def fake_chat(*args: object, **kwargs: Any) -> str:
        prompts.append(str(kwargs["messages"][1]["content"]))
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    return prompts


# ── Router ───────────────────────────────────────────────────────────────────
def test_the_router_prompt_describes_the_create_request() -> None:
    assert "- create_request:" in router_mod.ROUTER_SYSTEM
    assert "파일을 가리키는 말이 있을 때만" in router_mod.ROUTER_SYSTEM
    assert "공지 써줘" in router_mod.ROUTER_SYSTEM
    # The format is read from the message, not asked of the model (운하 2027-01-02).
    # 형식은 메시지에서 읽는다. 모델에게 묻지 않는다 (운하 2027-01-02).
    assert "file_format" not in router_mod.ROUTER_SYSTEM


async def test_a_message_that_names_a_file_is_a_create_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, _CREATE)
    out = await router_mod.router_node(_state("위 내용을 PDF로 정리해줘"))
    assert out["route"] == Route.CREATE_REQUEST
    # The format is the one written in the message.
    # 형식은 메시지에 적힌 것이다.
    assert out["file_format"] == "pdf"
    assert out["revise"] is False


async def test_the_format_comes_from_the_message_only(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 운하 2027-01-02: the model is not asked for a format, and one it adds is not
    # read. Both files are made either way; the format only orders the buttons.
    # 운하 2027-01-02: 모델에게 형식을 묻지 않고, 모델이 덧붙여도 읽지 않는다. 파일은
    # 어느 쪽이든 둘 다 만들어지고 형식은 단추 순서만 정한다.
    _model_says(monkeypatch, '{"route": "create_request", "file_format": "docx"}')
    out = await router_mod.router_node(_state("회칙 요약을 파일로 만들어줘"))
    assert out["route"] == Route.CREATE_REQUEST
    assert out["file_format"] is None

    out = await router_mod.router_node(_state("회칙 요약을 워드로 만들어줘"))
    assert out["file_format"] == "docx"


async def test_a_message_that_names_no_file_stays_a_chat_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, _CREATE)
    out = await router_mod.router_node(_state("공지 써줘"))
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert out["file_format"] is None
    assert out["revise"] is False


async def test_attachment_text_does_not_count_as_naming_a_file(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, _CREATE)
    state = _state("공지 써줘")
    state["query"] = '공지 써줘\n\n<attachment name="a.pdf">\n이 파일은 문서입니다\n</attachment>'
    out = await router_mod.router_node(state)
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_a_change_to_the_file_just_made_needs_no_file_word(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    prompts = _model_says(monkeypatch, _CREATE)
    state = _state("표 하나 추가해서 다시", previous_document={**_PREVIOUS, "fresh": True})
    out = await router_mod.router_node(state)
    assert out["route"] == Route.CREATE_REQUEST
    assert out["revise"] is True
    assert "직전 답: 문서 '신입 부원 안내문' 파일을 만들었음" in prompts[0]


async def test_an_older_file_is_changed_only_when_the_message_names_a_file(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    prompts = _model_says(monkeypatch, _CREATE)
    older = {**_PREVIOUS, "fresh": False}
    out = await router_mod.router_node(_state("표 하나 추가해서 다시", previous_document=older))
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert "직전 답: 문서" not in prompts[0]

    out = await router_mod.router_node(
        _state("회비 표 추가해서 워드로 다시 만들어줘", previous_document=older)
    )
    assert out["route"] == Route.CREATE_REQUEST
    assert out["revise"] is True
    assert out["file_format"] == "docx"


async def test_a_new_file_in_the_same_chat_does_not_change_the_earlier_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, _CREATE)
    state = _state("회칙 요약을 PDF로 만들어줘", previous_document={**_PREVIOUS, "fresh": True})
    out = await router_mod.router_node(state)
    assert out["route"] == Route.CREATE_REQUEST
    assert out["revise"] is False


async def test_a_members_create_request_stays_a_create_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, _CREATE)
    out = await router_mod.router_node(_state("다도 순서를 PDF로 만들어줘", role="member"))
    assert out["route"] == Route.CREATE_REQUEST
    assert out["file_format"] == "pdf"


async def test_with_the_model_down_the_keyword_rule_finds_a_create_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, RuntimeError("model down"))
    out = await router_mod.router_node(_state("회칙 요약을 워드로 만들어줘"))
    assert out["route"] == Route.CREATE_REQUEST
    assert out["file_format"] == "docx"

    out = await router_mod.router_node(_state("공지 써줘"))
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert out["file_format"] is None


async def test_other_routes_and_a_picked_route_carry_no_file_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, '{"route": "knowledge_query", "file_format": "pdf"}')
    out = await router_mod.router_node(_state("회비는 얼마예요?"))
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert out["file_format"] is None and out["revise"] is False

    out = await router_mod.router_node(_state("PDF로 만들어줘", forced_route=Route.KNOWLEDGE_QUERY))
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert out["file_format"] is None and out["revise"] is False


# ── file_list and rerank ─────────────────────────────────────────────────────
def test_file_list_hands_a_create_request_on_without_looking(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    looked: list[str] = []
    monkeypatch.setattr(file_list_mod, "files_for", lambda question, user: looked.append(question))
    state = _state("회의록 파일로 정리해줘", route=Route.CREATE_REQUEST)
    assert file_list_mod.file_list_node(state) == {"file_list_hit": False}
    assert looked == []


def _rerank_with(monkeypatch: pytest.MonkeyPatch, score: float) -> list[str]:
    scored: list[str] = []

    def fake_rerank(query: str, candidates: list[dict[str, Any]], **_: Any) -> list[dict[str, Any]]:
        scored.append(query)
        return [{"payload": {"i": 0}, "rerank_score": score}]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)
    monkeypatch.setattr(settings, "rerank_threshold", 0.2)
    monkeypatch.setattr(settings, "rerank_confident", 0.5)
    monkeypatch.setattr(rerank_mod, "standalone_question", lambda question, history: None)
    return scored


def _rerank_state(question: str) -> State:
    return _state(
        question,
        route=Route.CREATE_REQUEST,
        retries=0,
        candidates=[{"payload": {}, "score": 1.0}],
    )


def test_found_material_goes_to_the_document(monkeypatch: pytest.MonkeyPatch) -> None:
    scored = _rerank_with(monkeypatch, 0.9)
    out = rerank_mod.rerank_node(_rerank_state("신입 부원 안내문 워드로 만들어줘"))
    assert out["route_after"] == "generate_document"
    assert len(out["reranked"]) == 1
    # The file phrase is not part of what is looked up.
    # 파일 요청 문구는 찾는 내용이 아니다.
    assert scored == ["신입 부원 안내문"]


def test_without_material_the_document_is_still_written_from_nothing_found(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _rerank_with(monkeypatch, 0.05)
    out = rerank_mod.rerank_node(_rerank_state("위 내용을 PDF로 정리해줘"))
    assert out == {"reranked": [], "rerank_borderline": False, "route_after": "generate_document"}


# ── generate_document ────────────────────────────────────────────────────────
def _reranked() -> list[dict[str, Any]]:
    return [
        {
            "payload": {
                "context_header": "[문서: guide.md]",
                "text": "개인 컵을 가져옵니다.",
                "source_file": "guide.md",
                "locator": "p.1",
                "category": "테스트",
                "semester": "2025-1",
            },
            "rerank_score": 0.9,
        }
    ]


def _writer(monkeypatch: pytest.MonkeyPatch, reply: str | Exception) -> dict[str, Any]:
    captured: dict[str, Any] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        captured["max_tokens"] = max_tokens
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(document_mod, "complete", fake_complete)
    return captured


def test_the_document_is_written_from_the_material_with_the_rules(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _writer(monkeypatch, "# 신입 부원 안내문\n\n개인 컵을 가져옵니다 [1].")
    state = _state("신입 부원 안내문 워드로 만들어줘", reranked=_reranked(), history=[])
    out = document_mod.generate_document_node(state)
    assert out["document"] is True
    assert out["document_grounded"] is True
    assert out["answer"].startswith("# 신입 부원 안내문")
    text = captured["user_text"]
    assert text.startswith("요청: 신입 부원 안내문 워드로 만들어줘")
    assert "자료:\n[1] [문서: guide.md]" in text
    assert document_mod.DOCUMENT_RULES in text
    assert document_mod.NO_MATERIAL not in text
    assert "직전 문서" not in text
    assert captured["max_tokens"] == settings.max_tokens_generate


def test_without_material_the_prompt_says_so_and_carries_the_conversation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _writer(monkeypatch, "# 정리\n\n앞 대화 내용입니다.")
    history = [
        {"role": "user", "content": "다도 순서 알려줘"},
        {"role": "assistant", "content": "먼저 다관을 데웁니다."},
    ]
    state = _state("위 내용을 PDF로 정리해줘", reranked=[], history=history)
    out = document_mod.generate_document_node(state)
    assert out["document"] is True
    assert out["document_grounded"] is False
    assert document_mod.NO_MATERIAL in captured["user_text"]
    assert "먼저 다관을 데웁니다." in captured["user_text"]


def test_a_change_request_carries_the_earlier_document(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _writer(monkeypatch, "# 신입 부원 안내문\n\n고친 본문입니다.")
    state = _state(
        "표 하나 추가해서 다시",
        reranked=[],
        revise=True,
        previous_document={**_PREVIOUS, "fresh": True},
    )
    document_mod.generate_document_node(state)
    assert document_mod.REVISE_RULE in captured["user_text"]
    assert "직전 문서:\n# 신입 부원 안내문\n\n앞 버전 본문입니다." in captured["user_text"]


def test_a_new_document_does_not_carry_the_earlier_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _writer(monkeypatch, "# 회칙 요약\n\n본문입니다.")
    state = _state(
        "회칙 요약을 PDF로 만들어줘",
        reranked=[],
        revise=False,
        previous_document={**_PREVIOUS, "fresh": True},
    )
    document_mod.generate_document_node(state)
    assert "앞 버전 본문입니다." not in captured["user_text"]


def test_a_refusal_or_an_empty_reply_is_not_a_document(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _writer(monkeypatch, ModelRefusalError("refused"))
    out = document_mod.generate_document_node(_state("PDF로 만들어줘", reranked=[]))
    assert out["document"] is False
    assert out["answer"] == REFUSAL_ANSWER

    _writer(monkeypatch, "   \n")
    out = document_mod.generate_document_node(_state("PDF로 만들어줘", reranked=[]))
    assert out["document"] is False
    assert out["answer"] == document_mod.EMPTY_DOCUMENT


# ── The whole way ────────────────────────────────────────────────────────────
def test_the_graph_has_the_document_path() -> None:
    edges = {(e.source, e.target) for e in graph_mod.build_graph().get_graph().edges}
    assert ("rerank", "generate_document") in edges
    assert ("generate_document", "cite") in edges
    assert ("router", "kg_expand") not in edges


async def test_a_create_request_runs_search_then_document_then_cite(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model_says(monkeypatch, _CREATE)
    visited: list[str] = []

    def node(name: str, out: dict[str, Any]) -> Any:
        def run(state: State) -> dict[str, Any]:
            visited.append(name)
            return out

        return run

    reranked = _reranked()
    monkeypatch.setattr(
        graph_mod, "retrieve_knowledge", node("retrieve_knowledge", {"candidates": reranked})
    )
    monkeypatch.setattr(graph_mod, "retrieve_handover", node("retrieve_handover", {}))
    monkeypatch.setattr(graph_mod, "permission_node", node("permission", {}))
    monkeypatch.setattr(
        graph_mod,
        "rerank_node",
        node("rerank", {"reranked": reranked, "route_after": "generate_document"}),
    )
    monkeypatch.setattr(graph_mod, "generate_node", node("generate", {"answer": "답"}))
    monkeypatch.setattr(
        graph_mod,
        "generate_document_node",
        node(
            "generate_document",
            {"answer": "# 제목\n\n본문 [1].", "document": True, "document_grounded": True},
        ),
    )
    app = graph_mod.build_graph()
    final = await app.ainvoke(
        {
            "query": "다도 순서를 PDF로 만들어줘",
            "question": "다도 순서를 PDF로 만들어줘",
            "user": {"id": "u", "email": "e", "role": "member"},
            "forced_route": None,
            "previous_document": None,
        },
        {"configurable": {"thread_id": "create-session"}},
    )
    assert visited == ["retrieve_knowledge", "permission", "rerank", "generate_document"]
    assert final["route"] == Route.CREATE_REQUEST
    assert final["file_format"] == "pdf"
    assert final["document"] is True
    assert final["answer"] == "# 제목\n\n본문 [1]."
    assert [citation["source_file"] for citation in final["citations"]] == ["guide.md"]
