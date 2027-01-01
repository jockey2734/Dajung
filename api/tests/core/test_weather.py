"""기상청 weather client: base hour, parsing, fallback hour, cache, key hygiene.

기상청 날씨 클라이언트: 기준 시각·파싱·한 시간 전 값·캐시·키 위생.
Every HTTP exchange goes through httpx.MockTransport — nothing leaves the process.
모든 HTTP 교환은 httpx.MockTransport를 거친다 — 프로세스 밖으로 나가는 것은 없다.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import datetime
from typing import Any

import httpx
import pytest

from api.app.core import weather
from api.app.core.clock import KST
from api.app.core.config import settings
from api.app.core.weather import (
    Precipitation,
    Weather,
    current_weather,
    weather_line,
    weather_material,
)

Handler = Callable[[httpx.Request], httpx.Response]
KEY = "kma-test-key"
NO_DATA = {"response": {"header": {"resultCode": "03", "resultMsg": "NO_DATA"}}}


@pytest.fixture(autouse=True)
def fresh(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "kma_service_key", KEY)
    monkeypatch.setattr(weather, "_cache", None)


def _install(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(
        weather, "_make_client", lambda: httpx.Client(transport=httpx.MockTransport(wrapped))
    )
    return seen


def _payload(**values: str) -> dict[str, Any]:
    reading = {"PTY": "0", "REH": "60", "RN1": "0", "T1H": "-9.8", "WSD": "1"} | values
    items = [{"category": name, "obsrValue": value} for name, value in reading.items()]
    return {
        "response": {
            "header": {"resultCode": "00", "resultMsg": "NORMAL_SERVICE"},
            "body": {"items": {"item": items}},
        }
    }


def _ok(**values: str) -> Handler:
    return lambda request: httpx.Response(200, json=_payload(**values))


def _at(hour: int, minute: int, day: int = 2) -> datetime:
    return datetime(2027, 1, day, hour, minute, tzinfo=KST)


def test_the_latest_hour_is_read_for_the_fixed_cell(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = _install(monkeypatch, _ok())

    got = current_weather(_at(6, 25))

    assert got == Weather(
        observed_at=_at(6, 0),
        temperature=-9.8,
        humidity=60,
        wind=1.0,
        precipitation=Precipitation.NONE,
    )
    (request,) = seen
    params = request.url.params
    assert (params["base_date"], params["base_time"]) == ("20270102", "0600")
    assert (params["nx"], params["ny"], params["dataType"]) == ("60", "127", "JSON")
    assert params["serviceKey"] == KEY


@pytest.mark.parametrize(
    ("now", "base"),
    [
        (_at(6, 5), ("20270102", "0500")),
        # Just past midnight the reading is yesterday's 23:00.
        # 자정 직후의 관측값은 어제 23시 것이다.
        (_at(0, 5), ("20270101", "2300")),
    ],
)
def test_before_ten_past_the_hour_before_is_asked(
    monkeypatch: pytest.MonkeyPatch, now: datetime, base: tuple[str, str]
) -> None:
    seen = _install(monkeypatch, _ok())
    assert current_weather(now) is not None
    params = seen[0].url.params
    assert (params["base_date"], params["base_time"]) == base


def test_an_hour_with_no_reading_falls_back_one_hour(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        late = request.url.params["base_time"] == "0600"
        return httpx.Response(200, json=NO_DATA if late else _payload(T1H="-9.5"))

    seen = _install(monkeypatch, handler)
    got = current_weather(_at(6, 25))
    assert got is not None
    assert (got.observed_at, got.temperature) == (_at(5, 0), -9.5)
    assert [r.url.params["base_time"] for r in seen] == ["0600", "0500"]


def test_no_temperature_is_no_weather_and_is_not_asked_again_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _install(monkeypatch, _ok(T1H="-999"))
    assert current_weather(_at(6, 25)) is None
    assert current_weather(_at(6, 26)) is None
    # Two hours tried once; the failure is kept for kma_retry_s.
    # 두 시각을 한 번씩 시도했다. 실패는 kma_retry_s 동안 담아 둔다.
    assert len(seen) == 2


def test_a_reading_is_kept_and_asked_again_after_its_time(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _install(monkeypatch, _ok())
    assert current_weather(_at(6, 25)) == current_weather(_at(6, 40))
    assert len(seen) == 1

    monkeypatch.setattr(settings, "kma_cache_ttl_s", 0)
    monkeypatch.setattr(weather, "_cache", None)
    current_weather(_at(6, 25))
    current_weather(_at(6, 25))
    assert len(seen) == 3


@pytest.mark.parametrize(
    ("minute", "late", "kept"),
    [
        # The full time, then only until ten past the next hour.
        # 정해진 시간만큼, 그다음에는 다음 정시 10분까지만.
        (25, False, 1800),
        (55, False, 900),
        # The newest hour is not out yet: ask again soon.
        # 최신 정시 값이 아직 없다: 곧 다시 묻는다.
        (12, True, 300),
    ],
)
def test_a_reading_is_not_kept_past_the_next_one(
    monkeypatch: pytest.MonkeyPatch, minute: int, late: bool, kept: int
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        missing = late and request.url.params["base_time"] == "0600"
        return httpx.Response(200, json=NO_DATA if missing else _payload())

    _install(monkeypatch, handler)
    monkeypatch.setattr("time.monotonic", lambda: 0.0)
    assert current_weather(_at(6, minute)) is not None
    assert weather._cache is not None
    assert weather._cache[0] == kept


def test_without_the_key_nothing_is_called(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "kma_service_key", "")
    seen = _install(monkeypatch, _ok())
    assert current_weather(_at(6, 25)) is None
    assert seen == []


def _raising(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectTimeout("timed out", request=request)


@pytest.mark.parametrize(
    "handler",
    [
        _raising,
        lambda request: httpx.Response(500, text="error"),
        # A refused key: status 200 with an XML body.
        # 거부된 키: 상태 200에 XML 본문.
        lambda request: httpx.Response(200, text="<OpenAPI_ServiceResponse/>"),
        lambda request: httpx.Response(200, json={"response": {"header": {}}}),
    ],
)
def test_a_failed_call_is_no_weather(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> None:
    _install(monkeypatch, handler)
    assert current_weather(_at(6, 25)) is None
    # The request URL carries the key, so httpx's request log stays off.
    # 요청 URL에 키가 실리므로 httpx의 요청 로그는 꺼 둔다.
    assert logging.getLogger("httpx").level == logging.WARNING


@pytest.mark.parametrize(
    ("code", "kind"),
    [
        ("0", Precipitation.NONE),
        ("1", Precipitation.RAIN),
        ("2", Precipitation.SLEET),
        ("3", Precipitation.SNOW),
        ("5", Precipitation.RAIN),
        ("6", Precipitation.SLEET),
        ("7", Precipitation.SNOW),
        ("-999", None),
    ],
)
def test_the_precipitation_code_is_read(
    monkeypatch: pytest.MonkeyPatch, code: str, kind: Precipitation | None
) -> None:
    _install(monkeypatch, _ok(PTY=code))
    got = current_weather(_at(6, 25))
    assert got is not None
    assert got.precipitation == kind


def test_the_prompt_line_and_the_web_material_carry_the_reading() -> None:
    reading = Weather(_at(6, 0), -9.8, 60, 1.0, Precipitation.NONE)
    assert weather_line(reading, "상대가 날씨나 마실 것을 말할 때만 쓴다.") == (
        "(지금 날씨, 기상청 관측, 성균관대 명륜 부근 06:00: 기온 -9.8도, 습도 60%, "
        "비·눈 없음, 바람 1m/s. 상대가 날씨나 마실 것을 말할 때만 쓴다.)"
    )
    assert weather_material(reading) == {
        "title": "기상청 초단기실황 (성균관대 명륜 부근, 06:00 관측)",
        "url": "https://www.weather.go.kr/w/index.do",
        "text": "성균관대 명륜 부근의 지금 날씨: 기온 -9.8도, 습도 60%, 비·눈 없음, 바람 1m/s.",
        "date": "2027-01-02",
        "read": True,
        "observed": True,
    }
    # What the station did not report is left out, not guessed.
    # 관측소가 내지 않은 값은 짐작하지 않고 뺀다.
    partial = Weather(_at(14, 0), 3.0, None, 2.5, None)
    assert "14:00: 기온 3.0도, 바람 2.5m/s. " in weather_line(partial, "쓴다.")
    snow = Weather(_at(14, 0), -1.3, 85, None, Precipitation.SNOW)
    assert "기온 -1.3도, 습도 85%, 눈. " in weather_line(snow, "쓴다.")
