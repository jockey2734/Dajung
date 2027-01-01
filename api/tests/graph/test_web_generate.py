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
    WEB_ANSWER_HINT,
    WEB_DISCLAIMER,
    WEB_FAILED_MESSAGE,
    WEB_NONE_MESSAGE,
    WEB_OFF_MESSAGE,
    web_generate_node,
)
from api.app.graph.state import Route
from api.app.llm.anthropic_client import (
    WEB_MATERIAL_RULES,
    answer_system_blocks,
    web_material_system_blocks,
)
from api.app.rag.answer import today_line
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


@pytest.mark.parametrize(
    ("reply", "body"),
    [
        # Seen on 2027-01-02: "10월 1일입니다,." and "참고한 웹 자료:,,,,".
        # 2027-01-02에 본 것: "10월 1일입니다,."와 "참고한 웹 자료:,,,,".
        ("국제 커피의 날은 10월 1일입니다 [1], [2].", "국제 커피의 날은 10월 1일입니다."),
        (
            "일본은 10월 1일 [1],[2], [3]이고 한국도 같아요 [2].",
            "일본은 10월 1일이고 한국도 같아요.",
        ),
        ("여러 글이 같은 날짜를 적었어요 [1]~[3].", "여러 글이 같은 날짜를 적었어요."),
        ("두 글이 같아요 [1] · [2]\n- 가격은 이만 원 [2]", "두 글이 같아요\n- 가격은 이만 원"),
        # A closing line that was only a label and its numbers goes whole.
        # 이름표와 번호뿐인 마지막 줄은 통째로 뺀다.
        ("11월에 열려요 [1].\n\n출처: [1], [2]", "11월에 열려요."),
        ("11월에 열려요 [1].\n\n참고한 웹 자료: [1]~[3]", "11월에 열려요."),
        # A line that opens a list keeps its colon: only the last line is looked at.
        # 목록을 여는 줄의 쌍점은 남는다: 마지막 줄만 본다.
        ("일정은 이래요 [1]:\n- 11월 코엑스 [1]", "일정은 이래요:\n- 11월 코엑스"),
        # A comma that joins words, not numbers, stays.
        # 번호가 아니라 말을 잇는 쉼표는 남는다.
        ("원두는 만 원 [1], 드립백은 오천 원 [2]이에요.", "원두는 만 원, 드립백은 오천 원이에요."),
    ],
)
def test_numbers_written_side_by_side_leave_nothing_behind(
    monkeypatch: pytest.MonkeyPatch, reply: str, body: str
) -> None:
    _writer(monkeypatch, reply)
    out = web_generate_node(_state("found"))
    assert out["answer"] == f"{WEB_DISCLAIMER}\n{body}"
    # The numbers still pick the sources.
    # 번호는 여전히 출처를 고른다.
    assert out["citations"]


def test_the_question_closes_with_the_web_hint_and_carries_no_semester(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _writer(monkeypatch, "11월에 열려요 [1].")
    web_generate_node(_state("found"))
    user_text = calls[0]["user_text"]
    assert user_text.endswith(WEB_ANSWER_HINT)
    assert today_line(semester=False) in user_text
    assert "학기)" not in user_text
    assert "학기" not in today_line(semester=False)
    assert "학기)" in today_line()


def test_the_web_system_prompt_drops_the_club_date_rule_and_the_officer_line() -> None:
    # Only the rules and the clock block: the tone prompt is the club's and is not touched.
    # 규칙과 시각 블록만 본다: 말투 프롬프트는 동아리의 것이고 건드리지 않는다.
    assert "운영진" not in WEB_MATERIAL_RULES
    clock = web_material_system_blocks()[-1]["text"]
    assert clock.startswith("## 현재 시각\n오늘: ")
    assert "학기" not in clock
    assert "운영진" not in clock
    # A document answer keeps the semester and the club date rule.
    # 문서 답은 학기와 동아리용 날짜 규칙을 그대로 가진다.
    document_clock = answer_system_blocks()[-1]["text"]
    assert "현재 학기: " in document_clock
    assert "○○ 학기 자료 기준" in document_clock
    assert "운영진 확인을 안내한다" in document_clock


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
