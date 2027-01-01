"""web_search node: what the search gave, which pages are read, what stands in for
a page that could not be read.

web_search 노드: 검색이 준 것, 어떤 페이지를 읽는지, 읽지 못한 페이지를 무엇이 대신하는지.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph.nodes import web_search as node
from api.app.graph.nodes.web_search import web_search_node
from api.app.web import search as search_mod
from api.app.web.safe_fetch import FetchError
from api.app.web.search import SearchOutcome, SearchStatus, WebResult

_BODY = "서울 카페쇼는 11월에 코엑스에서 열린다. " * 20


def _result(n: int, url: str) -> WebResult:
    return WebResult(
        title=f"제목 {n}", url=url, snippet=f"요약 {n}", date="2026-12-30", source="web"
    )


RESULTS = (
    _result(1, "https://blog.naver.com/someone/1"),
    _result(2, "https://a.example.com/2"),
    _result(3, "https://b.example.com/3"),
    _result(4, "https://c.example.com/4"),
    _result(5, "https://d.example.com/5"),
)


def _keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    monkeypatch.setattr(settings, "naver_client_secret", "secret-test")


def _searching(monkeypatch: pytest.MonkeyPatch, outcome: SearchOutcome) -> list[str]:
    asked: list[str] = []

    def search(words: str) -> SearchOutcome:
        asked.append(words)
        return outcome

    _keys(monkeypatch)
    monkeypatch.setattr(search_mod, "search", search)
    return asked


def _state(question: str = "서울 카페쇼 일정") -> Any:
    return {"query": f"{question}\n<attachment>첨부 글</attachment>", "question": question}


def test_without_search_keys_nothing_is_searched(monkeypatch: pytest.MonkeyPatch) -> None:
    def forbidden(words: str) -> SearchOutcome:
        raise AssertionError("no search without keys")

    monkeypatch.setattr(search_mod, "search", forbidden)
    assert web_search_node(_state()) == {"web_outcome": None, "web_material": []}


def test_the_top_pages_are_read_and_the_rest_stay_summaries(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked = _searching(monkeypatch, SearchOutcome(SearchStatus.FOUND, RESULTS))
    fetched: list[str] = []

    def fetch_html(url: str) -> tuple[str, str]:
        fetched.append(url)
        if "b.example.com" in url:
            raise FetchError("timeout")
        return url, f"<html><body><article><p>{_BODY}</p></article></body></html>"

    monkeypatch.setattr(node, "fetch_html", fetch_html)

    out = web_search_node(_state())

    # The question alone is searched, never the attachment text.
    # 질문만 검색한다. 첨부 글은 검색하지 않는다.
    assert asked == ["서울 카페쇼 일정"]
    assert out["web_outcome"] == "found"
    # A NAVER blog post is never fetched, and only the first three other pages are.
    # 네이버 블로그 글은 받지 않고, 그 밖의 페이지도 앞의 셋만 받는다.
    assert sorted(fetched) == [
        "https://a.example.com/2",
        "https://b.example.com/3",
        "https://c.example.com/4",
    ]
    material = out["web_material"]
    assert [item["url"] for item in material] == [r.url for r in RESULTS]
    assert [item["read"] for item in material] == [False, True, False, True, False]
    assert material[1]["text"].startswith("서울 카페쇼는 11월에")
    assert len(material[1]["text"]) <= settings.web_page_chars
    # A page that could not be read is stood in for by its search summary.
    # 읽지 못한 페이지는 검색 요약이 대신한다.
    assert material[2]["text"] == "요약 3"
    assert material[0] == {
        "title": "제목 1",
        "url": "https://blog.naver.com/someone/1",
        "text": "요약 1",
        "date": "2026-12-30",
        "read": False,
    }


def test_a_page_with_almost_no_text_falls_back_to_its_summary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _searching(monkeypatch, SearchOutcome(SearchStatus.FOUND, RESULTS[1:2]))
    monkeypatch.setattr(node, "fetch_html", lambda url: (url, "<html><body>로그인</body></html>"))
    (item,) = web_search_node(_state())["web_material"]
    assert (item["text"], item["read"]) == ("요약 2", False)


@pytest.mark.parametrize(
    "outcome",
    [SearchOutcome(SearchStatus.NONE), SearchOutcome(SearchStatus.FAILED, reason="quota")],
)
def test_no_result_and_a_failed_search_read_no_page(
    monkeypatch: pytest.MonkeyPatch, outcome: SearchOutcome
) -> None:
    def forbidden(url: str) -> tuple[str, str]:
        raise AssertionError("no page to read")

    _searching(monkeypatch, outcome)
    monkeypatch.setattr(node, "fetch_html", forbidden)
    assert web_search_node(_state()) == {
        "web_outcome": outcome.status.value,
        "web_material": [],
    }


def test_a_question_with_nothing_to_search_is_not_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _searching(monkeypatch, SearchOutcome(SearchStatus.FOUND, RESULTS))
    out = web_search_node(_state("010-1234-5678"))
    assert out == {"web_outcome": "none", "web_material": []}
    assert asked == []
