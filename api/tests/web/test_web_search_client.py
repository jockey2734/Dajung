"""Web search client: mixing, one entry per address, site cap, failures, key hygiene.

웹 검색 클라이언트: 섞기, 주소당 한 번, 사이트 제한, 실패, 키 위생.
Every HTTP exchange goes through httpx.MockTransport — nothing leaves the process.
모든 HTTP 교환은 httpx.MockTransport를 거친다 — 프로세스 밖으로 나가는 것은 없다.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import httpx
import pytest

from api.app.core.config import settings
from api.app.web import search
from api.app.web.search import SearchStatus, WebResult, cap_domains, mix

# Synthetic credential sentinel — asserted absent from every log line.
# 합성 자격증명 표식 — 모든 로그 줄에 없음을 단언한다.
SENTINEL = "naver-sentinel-must-not-leak"
QUESTION = "서울 카페쇼 일정"

Handler = Callable[[httpx.Request], httpx.Response]


class _Recorder:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def info(self, event: str, **kw: Any) -> None:
        self.calls.append((event, kw))

    def warning(self, event: str, **kw: Any) -> None:
        self.calls.append((event, kw))


def _serve(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def recording(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    monkeypatch.setattr(settings, "naver_client_secret", SENTINEL)
    monkeypatch.setattr(
        search, "_make_client", lambda: httpx.Client(transport=httpx.MockTransport(recording))
    )
    return seen


def _item(n: int, site: str = "site", **more: str) -> dict[str, str]:
    return {
        "title": f"제목 {n}",
        "link": f"https://{site}{n}.example.com/p",
        "description": f"요약 {n}",
        **more,
    }


def _by_vertical(web: list[dict[str, str]], blog: list[dict[str, str]]) -> Handler:
    def handler(request: httpx.Request) -> httpx.Response:
        items = blog if request.url.path.endswith("/blog") else web
        return httpx.Response(200, json={"items": items})

    return handler


def test_web_documents_and_blog_posts_are_asked_together_and_mixed_two_to_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _serve(
        monkeypatch,
        _by_vertical(
            [_item(1), _item(2), _item(3)],
            [_item(11, "blog", postdate="20261230"), _item(12, "blog")],
        ),
    )

    outcome = search.search(QUESTION)

    assert outcome.status is SearchStatus.FOUND
    assert [r.title for r in outcome.results] == [
        "제목 1",
        "제목 2",
        "제목 11",
        "제목 3",
        "제목 12",
    ]
    assert [r.source for r in outcome.results] == ["web", "web", "blog", "web", "blog"]
    assert outcome.results[2].date == "2026-12-30"
    assert sorted(request.url.path.rsplit("/", 1)[-1] for request in seen) == ["blog", "webkr"]
    for request in seen:
        assert request.url.params["query"] == QUESTION
        assert request.url.params["display"] == str(settings.web_search_results)
        assert request.headers["X-NCP-APIGW-API-KEY-ID"] == "id-test"
        assert request.headers["X-NCP-APIGW-API-KEY"] == SENTINEL


def test_titles_and_summaries_lose_their_markup(monkeypatch: pytest.MonkeyPatch) -> None:
    item = {
        "title": "<b>카페쇼</b> 2027 &amp; 일정",
        "originallink": "https://news.example.com/a",
        "link": "https://portal.example.com/a",
        "description": "11월에   열리는 <b>카페쇼</b> &quot;안내&quot;",
        "pubDate": "Mon, 28 Dec 2026 10:00:00 +0900",
    }
    _serve(monkeypatch, _by_vertical([item], []))

    (result,) = search.search(QUESTION).results

    assert result == WebResult(
        title="카페쇼 2027 & 일정",
        url="https://news.example.com/a",
        snippet='11월에 열리는 카페쇼 "안내"',
        date="2026-12-28",
        source="web",
    )


def test_no_result_is_not_a_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    _serve(monkeypatch, _by_vertical([], []))
    outcome = search.search(QUESTION)
    assert outcome.status is SearchStatus.NONE
    assert outcome.results == ()


def test_one_source_failing_still_gives_the_other(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/blog"):
            return httpx.Response(500)
        return httpx.Response(200, json={"items": [_item(1)]})

    _serve(monkeypatch, handler)
    outcome = search.search(QUESTION)
    assert outcome.status is SearchStatus.FOUND
    assert [r.title for r in outcome.results] == ["제목 1"]


@pytest.mark.parametrize(
    ("status", "reason"), [(429, "quota"), (401, "auth"), (403, "blocked"), (500, "error")]
)
def test_a_refused_search_is_a_failure_with_its_kind(
    monkeypatch: pytest.MonkeyPatch, status: int, reason: str
) -> None:
    _serve(monkeypatch, lambda request: httpx.Response(status))
    outcome = search.search(QUESTION)
    assert outcome.status is SearchStatus.FAILED
    assert outcome.reason == reason


def test_a_timeout_is_a_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out", request=request)

    _serve(monkeypatch, handler)
    outcome = search.search(QUESTION)
    assert (outcome.status, outcome.reason) == (SearchStatus.FAILED, "timeout")


def test_without_keys_nothing_is_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = _serve(monkeypatch, lambda request: httpx.Response(200, json={"items": []}))
    monkeypatch.setattr(settings, "naver_client_secret", "")
    assert search.configured() is False
    outcome = search.search(QUESTION)
    assert (outcome.status, outcome.reason) == (SearchStatus.FAILED, "no_key")
    assert seen == []


def test_logs_carry_neither_the_search_words_nor_the_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    recorder = _Recorder()
    monkeypatch.setattr(search, "log", recorder)
    _serve(monkeypatch, _by_vertical([_item(1)], []))
    search.search(QUESTION)
    _serve(monkeypatch, lambda request: httpx.Response(429))
    search.search(QUESTION)

    assert len(recorder.calls) == 2
    logged = repr(recorder.calls)
    assert QUESTION not in logged and "카페쇼" not in logged
    assert SENTINEL not in logged


def _result(url: str) -> WebResult:
    return WebResult(title=url, url=url, snippet="", date="", source="web")


def test_mix_keeps_one_entry_per_address() -> None:
    a, b, c = (_result(f"https://{x}.example.com/") for x in "abc")
    assert mix([[a, b, c], [b, a]]) == [a, b, c]


def test_a_site_gets_two_places_before_others_fill_the_rest() -> None:
    same = [_result(f"https://www.one.example.com/{n}") for n in range(3)]
    mobile = _result("https://m.one.example.com/9")
    other = _result("https://two.example.com/")
    ordered = cap_domains([*same, mobile, other], 4)
    # www. and m. are the same site; its third and fourth pages wait behind the other site.
    # www.와 m.은 같은 사이트다. 그 사이트의 셋째·넷째 페이지는 다른 사이트 뒤로 간다.
    assert ordered == [same[0], same[1], other, same[2]]
