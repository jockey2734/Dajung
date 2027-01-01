"""web_generate node: the answer written from the web material our search read.

web_generate 노드: 자체 검색이 읽은 웹 자료로 쓰는 답.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph import graph as graph_mod
from api.app.graph.nodes import web_generate as web_mod
from api.app.graph.nodes import web_search as search_node
from api.app.graph.nodes.web_generate import (
    WEB_DISCLAIMER,
    WEB_FAILED_MESSAGE,
    WEB_NONE_MESSAGE,
    WEB_OFF_MESSAGE,
    web_generate_node,
)
from api.app.graph.state import Route
from api.app.llm.anthropic_client import WEB_MATERIAL_RULES
from api.app.web import search as search_mod
from api.app.web.search import SearchOutcome, SearchStatus, WebResult

MATERIAL = [
    {
        "title": "카페쇼 공식 안내",
        "url": "https://a.example.com/1",
        "text": "서울 카페쇼는 11월에 코엑스에서 열린다.",
        "date": "2026-12-30",
        "read": True,
    },
    {
        "title": "박람회 소식",
        "url": "https://b.example.com/2",
        "text": "입장권은 이만 원이다.",
        "date": "",
        "read": True,
    },
    {
        "title": "후기 모음",
        "url": "https://c.example.com/3",
        "text": "검색 요약뿐인 글.",
        "date": "",
        "read": False,
    },
]


def _writer(monkeypatch: pytest.MonkeyPatch, reply: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def complete(**kwargs: Any) -> str:
        calls.append(kwargs)
        return reply

    monkeypatch.setattr(web_mod, "complete", complete)
    return calls


def _state(outcome: str | None, material: list[dict[str, Any]] | None = None) -> Any:
    return {
        "query": "서울 카페쇼 언제 해?",
        "web_outcome": outcome,
        "web_material": MATERIAL if material is None else material,
        "answer_backend": "local",
        "user": {"id": "u-1", "role": "member"},
    }


@pytest.mark.parametrize(
    ("outcome", "message"), [("none", WEB_NONE_MESSAGE), ("failed", WEB_FAILED_MESSAGE)]
)
def test_no_result_and_a_failed_search_are_said_without_a_model_call(
    monkeypatch: pytest.MonkeyPatch, outcome: str, message: str
) -> None:
    calls = _writer(monkeypatch, "부르면 안 된다")
    out = web_generate_node(_state(outcome, []))
    assert out == {"answer": message, "model_used": "none", "citations": []}
    assert calls == []


def test_the_answer_is_written_from_the_numbered_material(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "llama_cpp_model", "local-test-model")
    calls = _writer(
        monkeypatch, "서울 카페쇼는 11월에 코엑스에서 열려요 [1]. 입장권은 이만 원이에요 [1, 2]."
    )

    out = web_generate_node(_state("found"))

    (call,) = calls
    assert call["backend"] == "local"
    assert "질문: 서울 카페쇼 언제 해?" in call["user_text"]
    assert "오늘: " in call["user_text"]
    assert (
        "[1] 카페쇼 공식 안내 (https://a.example.com/1, 2026-12-30)\n"
        "서울 카페쇼는 11월에 코엑스에서 열린다."
    ) in call["user_text"]
    assert "[3] 후기 모음 (https://c.example.com/3)\n검색 요약뿐인 글." in call["user_text"]
    assert any(block["text"] == WEB_MATERIAL_RULES for block in call["system_blocks"])
    # The numbers pick the sources and are taken out of the text.
    # 번호로 출처를 고르고, 본문에서는 뺀다.
    assert out["answer"] == (
        f"{WEB_DISCLAIMER}\n서울 카페쇼는 11월에 코엑스에서 열려요. 입장권은 이만 원이에요."
    )
    assert out["model_used"] == "local-test-model"
    assert out["citations"] == [
        {"kind": "web", "title": "카페쇼 공식 안내", "url": "https://a.example.com/1"},
        {"kind": "web", "title": "박람회 소식", "url": "https://b.example.com/2"},
    ]


def test_an_answer_that_names_no_number_lists_the_pages_that_were_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _writer(monkeypatch, "11월에 열려요. [9]")
    out = web_generate_node(_state("found"))
    assert [c["url"] for c in out["citations"]] == [
        "https://a.example.com/1",
        "https://b.example.com/2",
    ]
    assert out["answer"] == f"{WEB_DISCLAIMER}\n11월에 열려요."


def test_when_no_page_was_read_every_summary_is_a_source(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _writer(monkeypatch, "찾은 요약으로는 11월이에요.")
    summaries = [{**item, "read": False} for item in MATERIAL]
    out = web_generate_node(_state("found", summaries))
    assert len(out["citations"]) == 3


def test_without_search_keys_the_local_backend_has_no_web_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "answer_backend", "local")
    calls = _writer(monkeypatch, "부르면 안 된다")
    out = web_generate_node(_state(None, []))
    assert out == {"answer": WEB_OFF_MESSAGE, "model_used": "none", "citations": []}
    assert calls == []


async def test_a_web_turn_searches_the_web_then_answers_from_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The whole way through the compiled graph, for a member on the local backend.
    # 컴파일된 그래프를 끝까지 지난다. 로컬 백엔드의 부원 턴이다.
    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    monkeypatch.setattr(settings, "naver_client_secret", "secret-test")
    result = WebResult("카페쇼 공식 안내", "https://a.example.com/1", "11월 개최", "", "web")
    monkeypatch.setattr(
        search_mod, "search", lambda words: SearchOutcome(SearchStatus.FOUND, (result,))
    )
    monkeypatch.setattr(
        search_node,
        "fetch_html",
        lambda url: (
            url,
            "<html><body><p>" + "서울 카페쇼는 11월에 열린다. " * 20 + "</p></body></html>",
        ),
    )
    calls = _writer(monkeypatch, "11월에 열려요 [1].")
    app = graph_mod.build_graph()

    out = await app.ainvoke(
        {
            "query": "서울 카페쇼 언제 해?",
            "forced_route": Route.WEB_QUERY,
            "user": {"id": "member-1", "role": "member"},
        },
        {"configurable": {"thread_id": "web-own-search"}},
    )

    assert out["web_outcome"] == "found"
    assert "서울 카페쇼는 11월에 열린다." in calls[0]["user_text"]
    assert out["answer"] == f"{WEB_DISCLAIMER}\n11월에 열려요."
    assert out["citations"] == [
        {"kind": "web", "title": "카페쇼 공식 안내", "url": "https://a.example.com/1"}
    ]
