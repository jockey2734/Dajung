"""HTTP client for the stt service (ADR-046).

stt 서비스용 HTTP 클라이언트 (ADR-046).
The service takes the WAV as base64 inside JSON; it is on backnet only, so the
extra third in size costs nothing that matters for a 60 s clip (about 2.6 MB).
서비스는 WAV를 JSON 안 base64로 받는다. backnet 전용이라 60초 녹음(약 2.6MB)에서
커지는 3분의 1은 문제가 되지 않는다.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass

import httpx

from api.app.core.config import settings

SttLang = str


class SttRejected(Exception):
    """The service refused the audio (bad WAV, too long, unknown language).

    서비스가 음성을 거절했다 (잘못된 WAV, 너무 김, 없는 언어).
    """


class SttUnavailable(Exception):
    """The service could not be reached or failed.

    서비스에 닿지 못했거나 서비스가 실패했다.
    """


@dataclass(frozen=True)
class Transcript:
    """What the service heard: one line of text, its language and the audio length.

    서비스가 들은 것: 한 줄 글, 언어, 음성 길이.
    """

    text: str
    lang: str
    duration_s: float


def _make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(base_url=settings.stt_url, timeout=settings.stt_timeout_s)


async def transcribe(wav: bytes, lang: SttLang, phrases: list[str]) -> Transcript:
    """Send one WAV to the service and return its transcript.

    WAV 하나를 서비스에 보내고 받아 적은 글을 돌려준다.
    """
    body = {
        "lang": lang,
        "wav_b64": base64.b64encode(wav).decode("ascii"),
        "phrases": phrases,
    }
    try:
        async with _make_client() as client:
            resp = await client.post("/transcribe", json=body)
    except httpx.HTTPError as exc:
        raise SttUnavailable(str(exc)) from exc
    if resp.status_code == 400:
        try:
            reason = str(resp.json().get("error", ""))
        except ValueError:
            reason = resp.text
        raise SttRejected(reason)
    if resp.status_code != 200:
        raise SttUnavailable(f"stt returned {resp.status_code}")
    try:
        data = resp.json()
        return Transcript(
            text=str(data["text"]).strip(),
            lang=str(data["lang"]),
            duration_s=float(data["duration_s"]),
        )
    except (ValueError, KeyError, TypeError) as exc:
        raise SttUnavailable(f"stt answered in an unexpected shape: {exc}") from exc
