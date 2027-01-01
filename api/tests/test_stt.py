"""Speech input route, client and phrase tests (ADR-046). No network, no stt service.

음성 입력 라우트·클라이언트·구절 테스트 (ADR-046). 네트워크·stt 서비스 없이 돈다.
"""

from __future__ import annotations

import json
import struct
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import User
from api.app.routes import stt as stt_route
from api.app.stt import client as stt_client
from api.app.stt.phrases import build_phrases, phrases_for
from api.tests.conftest import ApiHarness

# The real client call, kept before the autouse fixture swaps it for a fake.
# autouse 픽스처가 가짜로 바꾸기 전의 진짜 클라이언트 호출.
real_transcribe = stt_client.transcribe


def _wav(seconds: float = 0.5) -> bytes:
    samples = int(16_000 * seconds)
    data = b"\x00\x00" * samples
    fmt = struct.pack("<HHIIHH", 1, 1, 16_000, 32_000, 2, 16)
    return (
        b"RIFF"
        + struct.pack("<I", 36 + len(data))
        + b"WAVEfmt "
        + struct.pack("<I", 16)
        + fmt
        + b"data"
        + struct.pack("<I", len(data))
        + data
    )


async def _headers(
    factory: async_sessionmaker[AsyncSession], role: str = "staff", email: str = "s@test.local"
) -> dict[str, str]:
    async with factory() as session:
        user = User(
            email=email,
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


@pytest.fixture(autouse=True)
def _stt_on(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    monkeypatch.setattr(settings, "stt_enabled", True)
    monkeypatch.setattr(settings, "stt_members", False)
    monkeypatch.setattr(settings, "stt_daily_limit", 3)
    stt_route._used.clear()
    calls: list[dict[str, Any]] = []

    async def fake_transcribe(wav: bytes, lang: str, phrases: list[str]) -> stt_client.Transcript:
        calls.append({"bytes": len(wav), "lang": lang, "phrases": phrases})
        return stt_client.Transcript(text="다즐링 있어?", lang=lang, duration_s=0.5)

    monkeypatch.setattr(stt_client, "transcribe", fake_transcribe)
    return calls


def _post(lang: str = "ko", audio: bytes | None = None) -> dict[str, Any]:
    return {
        "files": {"audio": ("voice.wav", _wav() if audio is None else audio, "audio/wav")},
        "data": {"lang": lang},
    }


async def test_status_for_executive(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    resp = await client.get("/stt", headers=await _headers(factory))
    assert resp.status_code == 200
    body = resp.json()
    assert body["enabled"] is True
    assert body["languages"] == ["ko", "en"]
    assert body["left_today"] == 3


async def test_status_off_when_disabled(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(settings, "stt_enabled", False)
    resp = await client.get("/stt", headers=await _headers(factory))
    assert resp.json()["enabled"] is False
    assert resp.json()["languages"] == []


async def test_transcribes_and_sends_korean_phrases(
    api_harness: ApiHarness, _stt_on: list[dict[str, Any]]
) -> None:
    client, factory, _ = api_harness
    resp = await client.post("/stt", headers=await _headers(factory), **_post("ko"))
    assert resp.status_code == 200
    assert resp.json() == {"text": "다즐링 있어?", "lang": "ko", "duration_s": 0.5}
    assert _stt_on[0]["lang"] == "ko"
    assert _stt_on[0]["phrases"] == phrases_for("ko")
    assert _stt_on[0]["phrases"], "Korean gets the glossary phrases"


async def test_english_gets_no_phrases(
    api_harness: ApiHarness, _stt_on: list[dict[str, Any]]
) -> None:
    client, factory, _ = api_harness
    resp = await client.post("/stt", headers=await _headers(factory), **_post("en"))
    assert resp.status_code == 200
    assert _stt_on[0]["phrases"] == []


async def test_disabled_returns_404(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(settings, "stt_enabled", False)
    resp = await client.post("/stt", headers=await _headers(factory), **_post())
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "stt_disabled"


async def test_member_refused_unless_switch_on(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory, role="member", email="m@test.local")
    resp = await client.post("/stt", headers=headers, **_post())
    assert resp.status_code == 403
    monkeypatch.setattr(settings, "stt_members", True)
    resp = await client.post("/stt", headers=headers, **_post())
    assert resp.status_code == 200


async def test_requires_login(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness
    resp = await client.post("/stt", **_post())
    assert resp.status_code == 401


async def test_unknown_language_refused(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    resp = await client.post("/stt", headers=await _headers(factory), **_post("fr"))
    assert resp.status_code in (400, 422)


async def test_non_wav_refused_before_the_service(
    api_harness: ApiHarness, _stt_on: list[dict[str, Any]]
) -> None:
    client, factory, _ = api_harness
    resp = await client.post("/stt", headers=await _headers(factory), **_post(audio=b"OggS" * 40))
    assert resp.status_code == 400
    assert _stt_on == []


async def test_oversize_refused(api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(settings, "stt_max_bytes", 1000)
    resp = await client.post("/stt", headers=await _headers(factory), **_post(audio=_wav(1.0)))
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "validation"


async def test_daily_limit(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)
    for _ in range(3):
        assert (await client.post("/stt", headers=headers, **_post())).status_code == 200
    resp = await client.post("/stt", headers=headers, **_post())
    assert resp.status_code == 429
    assert resp.json()["error"]["code"] == "stt_daily_limit"
    assert (await client.get("/stt", headers=headers)).json()["left_today"] == 0


async def test_owner_has_no_limit(api_harness: ApiHarness) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory, role="owner", email="o@test.local")
    for _ in range(5):
        assert (await client.post("/stt", headers=headers, **_post())).status_code == 200


async def test_service_down_is_503(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness

    async def down(wav: bytes, lang: str, phrases: list[str]) -> stt_client.Transcript:
        raise stt_client.SttUnavailable("connection refused")

    monkeypatch.setattr(stt_client, "transcribe", down)
    resp = await client.post("/stt", headers=await _headers(factory), **_post())
    assert resp.status_code == 503
    assert resp.json()["error"]["code"] == "stt_unavailable"


async def test_failed_conversion_is_not_counted(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    headers = await _headers(factory)

    async def down(wav: bytes, lang: str, phrases: list[str]) -> stt_client.Transcript:
        raise stt_client.SttUnavailable("down")

    monkeypatch.setattr(stt_client, "transcribe", down)
    await client.post("/stt", headers=headers, **_post())
    assert (await client.get("/stt", headers=headers)).json()["left_today"] == 3


# --- client -----------------------------------------------------------------


def _mock_client(
    monkeypatch: pytest.MonkeyPatch,
    handler: Callable[[httpx.Request], httpx.Response],
    seen: list[httpx.Request] | None = None,
) -> None:
    def record(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        return handler(request)

    monkeypatch.setattr(
        stt_client,
        "_make_client",
        lambda: httpx.AsyncClient(
            base_url="http://stt:8080", transport=httpx.MockTransport(record)
        ),
    )


async def test_client_sends_base64_and_reads_text(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[httpx.Request] = []
    _mock_client(
        monkeypatch,
        lambda r: httpx.Response(
            200, json={"text": " V60 비율 ", "lang": "ko", "duration_s": 1.5, "words": []}
        ),
        seen,
    )
    out = await real_transcribe(b"RIFFdata", "ko", ["V60"])
    assert out == stt_client.Transcript(text="V60 비율", lang="ko", duration_s=1.5)
    sent = json.loads(seen[0].content)
    assert sent == {"lang": "ko", "wav_b64": "UklGRmRhdGE=", "phrases": ["V60"]}
    assert seen[0].url.path == "/transcribe"


async def test_client_maps_400_to_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    _mock_client(monkeypatch, lambda r: httpx.Response(400, json={"error": "not a WAV file"}))
    with pytest.raises(stt_client.SttRejected, match="not a WAV"):
        await real_transcribe(b"x", "ko", [])


async def test_client_maps_500_and_bad_shape_to_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _mock_client(monkeypatch, lambda r: httpx.Response(500, text="boom"))
    with pytest.raises(stt_client.SttUnavailable):
        await real_transcribe(b"x", "ko", [])
    _mock_client(monkeypatch, lambda r: httpx.Response(200, json={"oops": 1}))
    with pytest.raises(stt_client.SttUnavailable):
        await real_transcribe(b"x", "ko", [])


async def test_client_maps_connection_error_to_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    _mock_client(monkeypatch, refuse)
    with pytest.raises(stt_client.SttUnavailable):
        await real_transcribe(b"x", "ko", [])


# --- phrases ----------------------------------------------------------------


def test_build_phrases_dedups_drops_long_and_caps() -> None:
    words = ["다정", " 다정 ", "", "가" * 41, "원두", "V60", "말차"]
    assert build_phrases(words, max_count=3, max_chars=40) == ["다정", "원두", "V60"]


def test_korean_phrases_respect_service_limits() -> None:
    phrases = phrases_for("ko")
    assert 0 < len(phrases) <= settings.stt_max_phrases
    assert all(len(p) <= settings.stt_max_phrase_chars for p in phrases)
    assert len(set(phrases)) == len(phrases)
    assert "다정" in phrases
