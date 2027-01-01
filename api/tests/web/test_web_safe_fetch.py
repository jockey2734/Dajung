"""Checked page fetch: inner addresses, redirects, size, type and encoding.

검사하는 페이지 받기: 내부 주소, 리다이렉트, 크기, 형식, 인코딩.
Names resolve from a table and every HTTP exchange goes through httpx.MockTransport
— nothing leaves the process.
이름은 표에서 풀고 모든 HTTP 교환은 httpx.MockTransport를 거친다 — 프로세스 밖으로
나가는 것은 없다.
"""

from __future__ import annotations

from collections.abc import Callable

import httpx
import pytest

from api.app.core.config import settings
from api.app.web import safe_fetch
from api.app.web.safe_fetch import FetchError, fetch_html, is_public

PUBLIC = "93.184.216.34"
PAGE = "<html><head><title>시험</title></head><body><p>본문</p></body></html>"

Handler = Callable[[httpx.Request], httpx.Response]


def _serve(
    monkeypatch: pytest.MonkeyPatch, handler: Handler, names: dict[str, list[str]] | None = None
) -> list[httpx.Request]:
    seen: list[httpx.Request] = []
    table = {"example.com": [PUBLIC], **(names or {})}

    def recording(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    def resolve(host: str, port: int) -> list[str]:
        if host not in table:
            raise OSError("unknown name")
        return table[host]

    monkeypatch.setattr(safe_fetch, "_resolve", resolve)
    monkeypatch.setattr(
        safe_fetch,
        "_make_client",
        lambda: httpx.Client(transport=httpx.MockTransport(recording), follow_redirects=False),
    )
    return seen


def _html(
    body: str | bytes = PAGE, content_type: str = "text/html; charset=utf-8"
) -> httpx.Response:
    content = body.encode() if isinstance(body, str) else body
    return httpx.Response(200, content=content, headers={"content-type": content_type})


@pytest.mark.parametrize(
    ("address", "public"),
    [
        ("93.184.216.34", True),
        ("2606:2800:220:1:248:1893:25c8:1946", True),
        ("127.0.0.1", False),
        ("10.0.0.5", False),
        ("172.17.0.1", False),
        ("192.168.0.10", False),
        ("169.254.169.254", False),
        ("100.64.0.1", False),
        ("0.0.0.0", False),
        ("224.0.0.1", False),
        ("::1", False),
        ("fe80::1", False),
        ("fc00::1", False),
        # An IPv4 address written inside an IPv6 one is judged as the IPv4 address.
        # IPv6 안에 적힌 IPv4 주소는 그 IPv4 주소로 판단한다.
        ("::ffff:127.0.0.1", False),
        ("::ffff:10.0.0.5", False),
        ("not-an-address", False),
    ],
)
def test_only_public_addresses_count_as_public(address: str, public: bool) -> None:
    assert is_public(address) is public


@pytest.mark.parametrize(
    ("url", "kind"),
    [
        ("ftp://example.com/", "scheme"),
        ("file:///etc/passwd", "scheme"),
        ("https://user:pw@example.com/", "userinfo"),
        ("http://example.com:8081/", "port"),
        ("https://example.com:80/", "port"),
        ("https:///path", "bad_url"),
        ("http://127.0.0.1/", "inner_address"),
        ("http://[::1]/", "inner_address"),
        ("http://inner.example.com/", "inner_address"),
        ("http://mixed.example.com/", "inner_address"),
        ("http://unknown.example.com/", "dns"),
    ],
)
def test_an_address_that_may_not_be_fetched_is_refused_before_any_request(
    monkeypatch: pytest.MonkeyPatch, url: str, kind: str
) -> None:
    seen = _serve(
        monkeypatch,
        lambda request: _html(),
        {
            "127.0.0.1": ["127.0.0.1"],
            "::1": ["::1"],
            "inner.example.com": ["10.0.0.7"],
            # One inner address among public ones is enough to refuse the name.
            # 공개 주소 사이에 내부 주소가 하나만 있어도 그 이름을 거절한다.
            "mixed.example.com": [PUBLIC, "192.168.0.3"],
        },
    )
    with pytest.raises(FetchError) as caught:
        fetch_html(url)
    assert caught.value.kind == kind
    assert seen == []


def test_the_connection_goes_to_the_checked_address_under_the_sites_name(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _serve(monkeypatch, lambda request: _html())

    final, page = fetch_html("https://example.com/a/b?x=1")

    assert (final, page) == ("https://example.com/a/b?x=1", PAGE)
    (request,) = seen
    assert request.url.host == PUBLIC
    assert (request.url.scheme, request.url.port, request.url.path) == ("https", None, "/a/b")
    assert request.url.query == b"x=1"
    assert request.headers["host"] == "example.com"
    assert request.extensions["sni_hostname"] == "example.com"


def test_a_redirect_is_followed_by_hand_and_checked_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.headers["host"] == "example.com":
            return httpx.Response(302, headers={"location": "https://next.example.com/new"})
        return _html()

    seen = _serve(monkeypatch, handler, {"next.example.com": ["93.184.216.40"]})

    final, _ = fetch_html("http://example.com/old")

    assert final == "https://next.example.com/new"
    assert [request.url.host for request in seen] == [PUBLIC, "93.184.216.40"]


@pytest.mark.parametrize(
    "location", ["http://127.0.0.1/admin", "http://inner.example.com/", "http://example.com:6333/"]
)
def test_a_redirect_into_the_inner_network_is_refused(
    monkeypatch: pytest.MonkeyPatch, location: str
) -> None:
    seen = _serve(
        monkeypatch,
        lambda request: httpx.Response(302, headers={"location": location}),
        {"127.0.0.1": ["127.0.0.1"], "inner.example.com": ["10.0.0.7"]},
    )
    with pytest.raises(FetchError) as caught:
        fetch_html("https://example.com/")
    assert caught.value.kind in {"inner_address", "port"}
    assert len(seen) == 1


def test_redirects_stop_at_the_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = _serve(monkeypatch, lambda request: httpx.Response(301, headers={"location": "/again"}))
    with pytest.raises(FetchError) as caught:
        fetch_html("https://example.com/")
    assert caught.value.kind == "too_many_redirects"
    assert len(seen) == settings.web_fetch_max_redirects + 1


def test_a_long_page_is_cut_at_the_size_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "web_fetch_max_bytes", 1000)
    _serve(monkeypatch, lambda request: _html("<p>" + "a" * 50_000))
    _, page = fetch_html("https://example.com/")
    assert len(page) == 1000


@pytest.mark.parametrize(
    ("response", "kind"),
    [
        (
            httpx.Response(200, content=b"%PDF-1.7", headers={"content-type": "application/pdf"}),
            "not_html",
        ),
        (
            httpx.Response(200, content=b"{}", headers={"content-type": "application/json"}),
            "not_html",
        ),
        (httpx.Response(404, content=b"none", headers={"content-type": "text/html"}), "status"),
        (httpx.Response(429), "status"),
    ],
)
def test_only_an_html_page_that_answered_ok_is_read(
    monkeypatch: pytest.MonkeyPatch, response: httpx.Response, kind: str
) -> None:
    _serve(monkeypatch, lambda request: response)
    with pytest.raises(FetchError) as caught:
        fetch_html("https://example.com/")
    assert caught.value.kind == kind


def test_a_network_error_carries_no_address(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("https://example.com/secret-path failed", request=request)

    _serve(monkeypatch, handler)
    with pytest.raises(FetchError) as caught:
        fetch_html("https://example.com/secret-path")
    assert str(caught.value) == "network"


def test_the_pages_own_charset_is_used_when_the_header_names_none(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = '<html><head><meta charset="euc-kr"><title>다정</title></head></html>'.encode("euc-kr")
    _serve(monkeypatch, lambda request: _html(body, "text/html"))
    _, page = fetch_html("https://example.com/")
    assert "<title>다정</title>" in page
