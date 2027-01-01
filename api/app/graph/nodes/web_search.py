"""Search the web for a web question and read the top pages (운하 2027-01-02).

웹 질문을 웹에서 검색하고 위쪽 페이지를 읽는다 (운하 2027-01-02).
"""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.graph.state import State
from api.app.web import search
from api.app.web.read import extract_main, is_naver_blog, matching_text
from api.app.web.safe_fetch import FetchError, fetch_html
from api.app.web.search import SearchStatus, WebResult
from api.app.web.terms import search_words

log = get_logger(__name__)

# A page that gave less text than this is not worth more than its search summary.
# 이보다 적게 나온 페이지는 검색 요약보다 나을 게 없다.
_MIN_PAGE_CHARS = 200


def _read(result: WebResult, asked: str) -> str | None:
    """The matching text of one result's page, or None when it could not be read.

    결과 1건의 페이지에서 질문과 맞는 글. 읽지 못하면 None.
    """
    try:
        final_url, page = fetch_html(result.url)
        _, text = extract_main(page, final_url)
    except FetchError as exc:
        log.info("web page skipped", kind=exc.kind)
        return None
    except Exception as exc:
        log.warning("web page failed", error=type(exc).__name__)
        return None
    if len(text) < _MIN_PAGE_CHARS:
        return None
    return matching_text(text, asked, settings.web_page_chars)


def read_results(results: tuple[WebResult, ...], asked: str) -> list[dict[str, Any]]:
    """Every result as answer material: the top pages read, the rest as summaries.

    모든 결과를 답 자료로: 위쪽 페이지는 읽고, 나머지는 요약으로.
    """
    started = time.monotonic()
    chosen = [r for r in results if not is_naver_blog(r.url)][: settings.web_pages_max]
    texts: dict[str, str | None] = {}
    if chosen:
        with ThreadPoolExecutor(max_workers=len(chosen)) as pool:
            for result, text in zip(
                chosen, pool.map(lambda r: _read(r, asked), chosen), strict=True
            ):
                texts[result.url] = text
    material = [
        {
            "title": result.title,
            "url": result.url,
            "text": texts.get(result.url) or result.snippet,
            "date": result.date,
            "read": bool(texts.get(result.url)),
        }
        for result in results
    ]
    log.info(
        "web pages",
        tried=len(chosen),
        read=sum(1 for text in texts.values() if text),
        chars=sum(len(str(item["text"])) for item in material),
        latency_ms=int((time.monotonic() - started) * 1000),
    )
    return material


def web_search_node(state: State) -> dict[str, Any]:
    """Write what the web search gave: found, none or failed, and the material.

    웹 검색 결과를 적는다: 찾음, 없음, 실패, 그리고 자료.
    Without the search keys nothing is searched here and `web_outcome` is None:
    web_generate then asks Anthropic's own web search, as before.
    검색 키가 없으면 여기서 검색하지 않고 `web_outcome`은 None이다. 그러면 web_generate가
    전처럼 Anthropic의 웹 검색에 묻는다.
    """
    assert "query" in state
    if not search.configured():
        return {"web_outcome": None, "web_material": []}
    question = state.get("question") or state["query"]
    words = search_words(question, state.get("history", []))
    if not words:
        return {"web_outcome": SearchStatus.NONE.value, "web_material": []}
    outcome = search.search(words)
    if outcome.status is not SearchStatus.FOUND:
        return {"web_outcome": outcome.status.value, "web_material": []}
    return {
        "web_outcome": SearchStatus.FOUND.value,
        "web_material": read_results(outcome.results, f"{words} {question}"),
    }
