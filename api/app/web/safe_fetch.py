"""Fetch a public web page without reaching anything inside the server's network.

서버 내부망에 닿지 않고 공개 웹 페이지를 받는다.
The address comes from a search result, so it is not trusted: the local model, the
database and the vector store all listen on inner addresses of this server. A page
is fetched only over http/https on the default port, from an address that is public,
and the connection goes to the very address that was checked, so a name cannot
answer "public" for the check and "inner" for the connection. Redirects are followed
by hand, a few at most, each checked the same way. Size and time are capped.
주소는 검색 결과에서 오므로 믿지 않는다: 로컬 모델, DB, 벡터 저장소가 모두 이 서버의
내부 주소에서 듣고 있다. 페이지는 http/https의 기본 포트로, 공개 주소에서만 받는다.
그리고 검사한 바로 그 주소로 접속한다. 그래서 같은 이름이 검사 때는 "공개", 접속 때는
"내부"로 답할 수 없다. 리다이렉트는 손으로 몇 번까지만 따라가고 매번 똑같이 검사한다.
크기와 시간에는 상한이 있다.
"""

from __future__ import annotations

import ipaddress
import re
import socket
import time
from urllib.parse import urljoin, urlsplit

import httpx

from api.app.core.config import settings

_PORTS = {"http": 80, "https": 443}
_REDIRECTS = {301, 302, 303, 307, 308}
# A browser's name: many sites answer an unknown client with an empty shell.
# 브라우저 이름을 쓴다: 모르는 클라이언트에는 빈 껍데기를 주는 사이트가 많다.
_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
_HEADER_CHARSET = re.compile(r"charset=[\"']?([\w.:-]+)", re.IGNORECASE)
_META_CHARSET = re.compile(rb"<meta[^>]+charset=[\"']?([\w.:-]+)", re.IGNORECASE)


class FetchError(Exception):
    """A page that was not fetched. `kind` says why, with no address in it.

    받지 못한 페이지. `kind`가 까닭을 말하며 주소는 담지 않는다.
    """

    def __init__(self, kind: str) -> None:
        super().__init__(kind)
        self.kind = kind


def _make_client() -> httpx.Client:
    """Blocking HTTP client — tests swap in a MockTransport here.

    동기 HTTP 클라이언트 — 테스트는 여기서 MockTransport로 바꾼다.
    Redirects are followed by hand and proxy settings of the environment are not
    read, so every connection is one this module checked.
    리다이렉트는 손으로 따라가고 환경의 프록시 설정은 읽지 않는다. 그래서 모든 접속이
    이 모듈이 검사한 접속이다.
    """
    return httpx.Client(
        timeout=settings.web_fetch_timeout_s, follow_redirects=False, trust_env=False
    )


def _resolve(host: str, port: int) -> list[str]:
    """Every address the name has — tests replace this.

    이름이 가진 모든 주소 — 테스트는 이것을 바꾼다.
    """
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(info[4][0]) for info in infos]


def is_public(address: str) -> bool:
    """Whether an address is on the public internet.

    주소가 공개 인터넷의 것인지.
    Inner, loopback, link-local, carrier-shared, reserved and multicast ranges are
    not. An IPv4 address written inside an IPv6 one is judged as the IPv4 address.
    내부, 루프백, 링크로컬, 통신사 공유, 예약, 멀티캐스트 대역은 아니다. IPv6 안에 적힌
    IPv4 주소는 그 IPv4 주소로 판단한다.
    """
    try:
        ip = ipaddress.ip_address(address.split("%")[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _target(url: str) -> tuple[str, str, int, str]:
    """(scheme, host, port, path with query) of an address this module may fetch.

    이 모듈이 받아도 되는 주소의 (스킴, 호스트, 포트, 쿼리 포함 경로).
    """
    try:
        parts = urlsplit(url.strip())
        port = parts.port
    except ValueError as exc:
        raise FetchError("bad_url") from exc
    scheme = parts.scheme.lower()
    if scheme not in _PORTS:
        raise FetchError("scheme")
    if parts.username is not None or parts.password is not None:
        raise FetchError("userinfo")
    if not parts.hostname:
        raise FetchError("bad_url")
    if port is not None and port != _PORTS[scheme]:
        raise FetchError("port")
    try:
        host = parts.hostname.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise FetchError("bad_url") from exc
    path = parts.path or "/"
    if parts.query:
        path = f"{path}?{parts.query}"
    return scheme, host, _PORTS[scheme], path


def public_address(host: str, port: int) -> str:
    """One address of `host` to connect to, after checking all of them are public.

    `host`의 주소가 전부 공개 주소인지 확인한 뒤, 접속할 주소 하나.
    """
    try:
        addresses = _resolve(host, port)
    except (OSError, UnicodeError) as exc:
        raise FetchError("dns") from exc
    if not addresses:
        raise FetchError("dns")
    if not all(is_public(address) for address in addresses):
        raise FetchError("inner_address")
    # IPv4 first: the container may have no IPv6 route.
    # IPv4를 먼저 쓴다: 컨테이너에 IPv6 경로가 없을 수 있다.
    return next((a for a in addresses if ":" not in a), addresses[0])


def _decode(raw: bytes, content_type: str) -> str:
    """Bytes as text: the header's charset, else the page's own, else UTF-8.

    바이트를 글로: 헤더의 문자 집합, 없으면 페이지가 적은 것, 그것도 없으면 UTF-8.
    """
    named = _HEADER_CHARSET.search(content_type)
    charset = named.group(1) if named else None
    if charset is None:
        meta = _META_CHARSET.search(raw[:4096])
        charset = meta.group(1).decode("ascii", "replace") if meta else "utf-8"
    try:
        return raw.decode(charset, errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


def _get(client: httpx.Client, url: str, deadline: float) -> tuple[int, str, str]:
    """One checked request: (status, Location or content type, page text).

    검사한 요청 1회: (상태, Location 또는 content type, 페이지 글).
    """
    scheme, host, port, path = _target(url)
    address = public_address(host, port)
    literal = f"[{address}]" if ":" in address else address
    # The connection goes to the checked address. The name still travels as the Host
    # header and as the TLS server name, so the site answers for it and its
    # certificate is verified against it.
    # 접속은 검사한 주소로 간다. 이름은 Host 헤더와 TLS 서버 이름으로 그대로 가므로,
    # 사이트는 그 이름으로 답하고 인증서도 그 이름으로 검증된다.
    request = client.build_request(
        "GET",
        f"{scheme}://{literal}:{port}{path}",
        headers={
            "Host": host,
            "User-Agent": _USER_AGENT,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "ko,en;q=0.8",
        },
        extensions={"sni_hostname": host},
    )
    try:
        response = client.send(request, stream=True)
    except httpx.TimeoutException as exc:
        raise FetchError("timeout") from exc
    except httpx.HTTPError as exc:
        raise FetchError("network") from exc
    try:
        status = response.status_code
        if status in _REDIRECTS:
            return status, response.headers.get("location", ""), ""
        content_type = response.headers.get("content-type", "").lower()
        if status != httpx.codes.OK:
            raise FetchError("status")
        if "html" not in content_type:
            raise FetchError("not_html")
        raw = bytearray()
        for chunk in response.iter_bytes():
            raw.extend(chunk)
            if len(raw) >= settings.web_fetch_max_bytes:
                break
            if time.monotonic() > deadline:
                raise FetchError("timeout")
        return (
            status,
            content_type,
            _decode(bytes(raw[: settings.web_fetch_max_bytes]), content_type),
        )
    except httpx.TimeoutException as exc:
        raise FetchError("timeout") from exc
    except httpx.HTTPError as exc:
        raise FetchError("network") from exc
    finally:
        response.close()


def fetch_html(url: str) -> tuple[str, str]:
    """(final address, page text) of a public HTML page, or FetchError.

    공개 HTML 페이지의 (마지막 주소, 페이지 글). 받지 못하면 FetchError.
    """
    deadline = time.monotonic() + settings.web_fetch_timeout_s
    with _make_client() as client:
        for _ in range(settings.web_fetch_max_redirects + 1):
            status, header, page = _get(client, url, deadline)
            if status not in _REDIRECTS:
                return url, page
            if not header:
                raise FetchError("redirect")
            url = urljoin(url, header)
            if time.monotonic() > deadline:
                raise FetchError("timeout")
    raise FetchError("too_many_redirects")
