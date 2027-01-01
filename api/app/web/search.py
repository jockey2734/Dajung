"""Web search through the NAVER API HUB search API (운하 2027-01-02).

NAVER API HUB 검색 API로 하는 웹 검색 (운하 2027-01-02).
One question is searched once: web documents and blog posts are asked for at the same
time and mixed. The caller learns which of three things happened: results were found,
nothing was found, or the search failed.
질문 하나를 한 번 검색한다: 웹문서와 블로그를 동시에 묻고 섞는다. 부르는 쪽은 셋 가운데
무엇이 일어났는지 안다: 결과가 있음, 결과가 없음, 검색 실패.
"""

from __future__ import annotations

import email.utils
import html
import re
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from enum import StrEnum
from typing import Any
from urllib.parse import urlparse

import httpx

from api.app.core.config import settings
from api.app.core.logging import get_logger

log = get_logger(__name__)

NAVER_BASE = "https://naverapihub.apigw.ntruss.com/search/v1/"
# Web documents first: two of them for every blog post.
# 웹문서가 먼저다: 블로그 1건에 웹문서 2건.
VERTICALS = ("webkr", "blog")
_MIX = (2, 1)
_SOURCE_NAME = {"webkr": "web", "blog": "blog"}
# The API gives at most this many per call.
# API가 한 번에 주는 최대 건수.
_MAX_DISPLAY = 20
_PER_DOMAIN = 2
_FAILURE_KIND = {401: "auth", 403: "blocked", 429: "quota"}
_BOLD = re.compile(r"</?b>")
_SPACE = re.compile(r"\s+")


class SearchStatus(StrEnum):
    FOUND = "found"
    NONE = "none"
    FAILED = "failed"


@dataclass(frozen=True)
class WebResult:
    """One search result: what the search engine said about a page.

    검색 결과 1건: 검색 엔진이 그 페이지에 대해 알려 준 것.
    """

    title: str
    url: str
    snippet: str
    date: str
    source: str


@dataclass(frozen=True)
class SearchOutcome:
    """What one search gave: its status, the results, and why it failed.

    검색 한 번의 결과: 상태, 결과 목록, 실패했다면 그 까닭.
    """

    status: SearchStatus
    results: tuple[WebResult, ...] = ()
    reason: str = ""


class _CallFailed(Exception):
    def __init__(self, kind: str) -> None:
        super().__init__(kind)
        self.kind = kind


def configured() -> bool:
    """Both keys are set (DAJUNG_NAVER_CLIENT_ID, DAJUNG_NAVER_CLIENT_SECRET).

    키 두 개가 다 있다 (DAJUNG_NAVER_CLIENT_ID, DAJUNG_NAVER_CLIENT_SECRET).
    """
    return bool(settings.naver_client_id and settings.naver_client_secret)


def _make_client() -> httpx.Client:
    """Blocking HTTP client — tests swap in a MockTransport here.

    동기 HTTP 클라이언트 — 테스트는 여기서 MockTransport로 바꾼다.
    """
    return httpx.Client(timeout=settings.web_search_timeout_s)


def _clean(text: object) -> str:
    return _SPACE.sub(" ", html.unescape(_BOLD.sub("", str(text or "")))).strip()


def _date(value: object) -> str:
    """'20261230' or an RFC 822 date as '2026-12-30'; '' when unknown.

    '20261230'이나 RFC 822 날짜를 '2026-12-30'으로. 모르면 ''.
    """
    text = str(value or "").strip()
    if re.fullmatch(r"\d{8}", text):
        return f"{text[:4]}-{text[4:6]}-{text[6:]}"
    if not text:
        return ""
    try:
        return email.utils.parsedate_to_datetime(text).date().isoformat()
    except (TypeError, ValueError):
        return ""


def domain_of(url: str) -> str:
    host = urlparse(url).netloc.lower()
    return re.sub(r"^(www|m)\.", "", host)


def _result(item: dict[str, Any], vertical: str) -> WebResult:
    return WebResult(
        title=_clean(item.get("title")),
        url=str(item.get("originallink") or item.get("link") or ""),
        snippet=_clean(item.get("description")),
        date=_date(item.get("postdate") or item.get("pubDate")),
        source=_SOURCE_NAME.get(vertical, vertical),
    )


def _call(client: httpx.Client, vertical: str, query: str, display: int) -> list[WebResult]:
    try:
        response = client.get(
            NAVER_BASE + vertical,
            params={"query": query, "display": display},
            headers={
                "X-NCP-APIGW-API-KEY-ID": settings.naver_client_id,
                "X-NCP-APIGW-API-KEY": settings.naver_client_secret,
            },
        )
    except httpx.TimeoutException as exc:
        raise _CallFailed("timeout") from exc
    except httpx.HTTPError as exc:
        # Never str() the exception: httpx messages can carry the request URL, and
        # with it the search words.
        # 예외를 str()하지 않는다: httpx 메시지에 요청 URL이, 그 안에 검색어가 들어갈 수
        # 있다.
        raise _CallFailed("network") from exc
    if response.status_code != httpx.codes.OK:
        raise _CallFailed(_FAILURE_KIND.get(response.status_code, "error"))
    try:
        items = response.json().get("items") or []
    except (ValueError, AttributeError) as exc:
        raise _CallFailed("parse") from exc
    return [_result(item, vertical) for item in items if isinstance(item, dict)]


def mix(lists: list[list[WebResult]]) -> list[WebResult]:
    """Round-robin merge, `_MIX[i]` from list i per round, one entry per address.

    돌아가며 합친다. 한 바퀴에 i번째 목록에서 `_MIX[i]`건씩, 같은 주소는 한 번만.
    """
    iterators = [iter(items) for items in lists]
    merged: list[WebResult] = []
    seen: set[str] = set()
    alive = True
    while alive:
        alive = False
        for index, iterator in enumerate(iterators):
            for _ in range(_MIX[index] if index < len(_MIX) else 1):
                result = next(iterator, None)
                if result is None:
                    break
                alive = True
                if result.url not in seen:
                    seen.add(result.url)
                    merged.append(result)
    return merged


def cap_domains(results: list[WebResult], count: int) -> list[WebResult]:
    """Different sites first: at most two results per site, then the rest in order.

    여러 사이트가 먼저다: 사이트마다 2건까지 앞에 두고, 나머지는 원래 순서로 채운다.
    """
    taken: dict[str, int] = {}
    first: list[WebResult] = []
    rest: list[WebResult] = []
    for result in results:
        domain = domain_of(result.url)
        if taken.get(domain, 0) < _PER_DOMAIN:
            taken[domain] = taken.get(domain, 0) + 1
            first.append(result)
        else:
            rest.append(result)
    return (first + rest)[:count]


def search(query: str) -> SearchOutcome:
    """Search the web once for `query`.

    `query`로 웹을 한 번 검색한다.
    A call that fails on one of the two sources still gives the other's results; it
    is a failure only when both fail. A quota refusal (429) is a failure too.
    두 검색 가운데 한쪽이 실패해도 다른 쪽 결과는 쓴다. 둘 다 실패해야 실패다. 한도
    초과(429)도 실패다.
    """
    if not configured():
        return SearchOutcome(SearchStatus.FAILED, reason="no_key")
    started = time.monotonic()
    count = max(1, min(settings.web_search_results, _MAX_DISPLAY))
    found: list[list[WebResult]] = []
    failures: list[str] = []

    def one(vertical: str) -> list[WebResult] | _CallFailed:
        try:
            with _make_client() as client:
                return _call(client, vertical, query, count)
        except _CallFailed as exc:
            return exc

    with ThreadPoolExecutor(max_workers=len(VERTICALS)) as pool:
        for outcome in pool.map(one, VERTICALS):
            if isinstance(outcome, _CallFailed):
                failures.append(outcome.kind)
            else:
                found.append([r for r in outcome if r.url and r.title])
    elapsed_ms = int((time.monotonic() - started) * 1000)
    if not found:
        # Sizes and kinds only: the search words are the person's question.
        # 크기와 종류만 남긴다: 검색어는 그 사람의 질문이다.
        log.warning("web_search", status="failed", failures=failures, latency_ms=elapsed_ms)
        return SearchOutcome(SearchStatus.FAILED, reason=failures[0])
    results = cap_domains(mix(found), count)
    status = SearchStatus.FOUND if results else SearchStatus.NONE
    log.info(
        "web_search",
        status=str(status),
        results=len(results),
        failures=failures,
        latency_ms=elapsed_ms,
    )
    return SearchOutcome(status, tuple(results))
