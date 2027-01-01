"""Current weather near the club's campus — 기상청 초단기실황 (ADR-049).

동아리 캠퍼스 근처의 지금 날씨 — 기상청 초단기실황 (ADR-049).
Lives in core/ so graph nodes import it without SQLAlchemy (same as fx.py).
그래프 노드가 SQLAlchemy 없이 import하도록 core/에 둔다 (fx.py와 동일).

One fixed grid cell, 명륜 (운하 2027-01-02). Only that cell's numbers go to 기상청:
nothing about the asker or the question. Without the key, or when the call fails or
has no reading, there is no weather: callers leave the line out.
격자 한 칸, 명륜으로 고정한다 (운하 2027-01-02). 기상청에는 그 칸의 번호만 간다: 묻는
사람이나 질문에 관한 것은 가지 않는다. 키가 없거나, 호출이 실패하거나, 관측값이 없으면
날씨는 없다: 부르는 쪽은 그 줄을 뺀다.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Any

import httpx

from api.app.core.clock import KST, now_kst
from api.app.core.config import settings
from api.app.core.logging import get_logger

log = get_logger(__name__)


def _silence_httpx_request_log() -> None:
    # httpx logs the full request URL at INFO, and that URL carries serviceKey. Same
    # guard as fx.py: pinned at import and again before each fetch.
    # httpx는 요청 URL 전체를 INFO로 남기고 그 URL에는 serviceKey가 실린다. fx.py와 같은
    # 가드: import 시점과 조회 직전에 고정한다.
    logging.getLogger("httpx").setLevel(logging.WARNING)


_silence_httpx_request_log()

KMA_ENDPOINT = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst"
# Shown wherever the numbers are shown: the data is 공공누리 type 1, source required.
# 숫자를 보이는 곳마다 함께 보인다: 공공누리 1유형이라 출처 표기가 조건이다.
SOURCE_NAME = "기상청 초단기실황"
SOURCE_URL = "https://www.weather.go.kr/w/index.do"
PLACE = "성균관대 명륜"
# The 5 km grid cell of 37.5883 N, 126.9936 E.
# 북위 37.5883, 동경 126.9936의 5km 격자 칸.
_NX, _NY = 60, 127
# A reading for the hour is served from about ten minutes past it.
# 그 시각의 관측값은 정시 10분쯤 뒤부터 나온다.
_READY_MINUTE = 10
# -998 and -999 mean the station had no reading.
# -998, -999는 관측값이 없다는 뜻이다.
_MISSING_BELOW = -900.0
_RESULT_OK = "00"


class Precipitation(StrEnum):
    NONE = "none"
    RAIN = "rain"
    SLEET = "sleet"
    SNOW = "snow"


# PTY codes: 1 rain, 2 rain and snow, 3 snow, 5 drops, 6 drops and flurries, 7 flurries.
# PTY 코드: 1 비, 2 비/눈, 3 눈, 5 빗방울, 6 빗방울눈날림, 7 눈날림.
_PTY = {
    0: Precipitation.NONE,
    1: Precipitation.RAIN,
    2: Precipitation.SLEET,
    3: Precipitation.SNOW,
    5: Precipitation.RAIN,
    6: Precipitation.SLEET,
    7: Precipitation.SNOW,
}
_PRECIPITATION_WORDS = {
    Precipitation.NONE: "비·눈 없음",
    Precipitation.RAIN: "비",
    Precipitation.SLEET: "비와 눈",
    Precipitation.SNOW: "눈",
}


@dataclass(frozen=True)
class Weather:
    # The hour of the reading, in KST.
    # 관측 시각(정시), KST.
    observed_at: datetime
    temperature: float
    humidity: int | None
    wind: float | None
    # None when the reading has no precipitation code: nothing is said about rain then.
    # 관측값에 강수 코드가 없으면 None: 그때는 비에 대해 아무 말도 하지 않는다.
    precipitation: Precipitation | None


# (monotonic deadline, weather or None). A failure is kept too, for a shorter time, so
# a broken API is not called on every chat turn.
# (monotonic 마감, 날씨 또는 None). 실패도 더 짧게 담아 둔다: 고장 난 API를 채팅 턴마다
# 부르지 않는다.
_cache: tuple[float, Weather | None] | None = None


def configured() -> bool:
    """The key is set (DAJUNG_KMA_SERVICE_KEY).

    키가 있다 (DAJUNG_KMA_SERVICE_KEY).
    """
    return bool(settings.kma_service_key)


def _make_client() -> httpx.Client:
    """Blocking HTTP client — tests swap in a MockTransport here.

    동기 HTTP 클라이언트 — 테스트는 여기서 MockTransport로 바꾼다.
    """
    return httpx.Client(timeout=settings.kma_timeout_s)


def _base_hours(now: datetime) -> list[datetime]:
    """The newest hour that should have a reading, then the hour before it.

    관측값이 있을 가장 최근 정시, 그리고 그 한 시간 전.
    """
    latest = now.astimezone(KST).replace(minute=0, second=0, microsecond=0)
    if now.astimezone(KST).minute < _READY_MINUTE:
        latest -= timedelta(hours=1)
    return [latest, latest - timedelta(hours=1)]


def _keep_for(weather: Weather | None, now: datetime) -> float:
    """Seconds to keep this answer: never past the moment a newer reading is due.

    이 답을 담아 둘 초. 새 관측값이 나올 때를 넘기지 않는다.
    """
    if weather is None:
        return settings.kma_retry_s
    due = weather.observed_at + timedelta(hours=1, minutes=_READY_MINUTE)
    left = (due - now).total_seconds()
    # Already due: the newest hour is late, so ask again soon.
    # 이미 나올 때가 지났다: 최신 정시 값이 늦는 것이니 곧 다시 묻는다.
    return min(settings.kma_cache_ttl_s, left) if left > 0 else settings.kma_retry_s


def _number(value: object) -> float | None:
    try:
        number = float(str(value))
    except ValueError:
        return None
    return None if number < _MISSING_BELOW else number


def _parse(payload: Any, base: datetime) -> Weather | None:
    """One hour's JSON as a Weather; None when it holds no temperature.

    한 시각의 JSON을 Weather로. 기온이 없으면 None.
    """
    try:
        response = payload["response"]
        if response["header"]["resultCode"] != _RESULT_OK:
            return None
        values = {
            str(item["category"]): item["obsrValue"] for item in response["body"]["items"]["item"]
        }
    except (KeyError, TypeError):
        return None
    temperature = _number(values.get("T1H"))
    if temperature is None:
        return None
    humidity = _number(values.get("REH"))
    code = _number(values.get("PTY"))
    return Weather(
        observed_at=base,
        temperature=temperature,
        humidity=None if humidity is None else round(humidity),
        wind=_number(values.get("WSD")),
        precipitation=None if code is None else _PTY.get(int(code)),
    )


def _fetch(client: httpx.Client, base: datetime) -> Weather | None:
    response = client.get(
        KMA_ENDPOINT,
        params={
            "serviceKey": settings.kma_service_key,
            "pageNo": 1,
            "numOfRows": 20,
            "dataType": "JSON",
            "base_date": base.strftime("%Y%m%d"),
            "base_time": base.strftime("%H00"),
            "nx": _NX,
            "ny": _NY,
        },
    )
    response.raise_for_status()
    # A refused key comes back as XML with status 200: not JSON, so no weather.
    # 거부된 키는 상태 200에 XML로 온다: JSON이 아니므로 날씨 없음.
    return _parse(response.json(), base)


def current_weather(now: datetime | None = None) -> Weather | None:
    """The latest reading at 명륜, or None. Cached: one call serves everyone.

    명륜의 가장 최근 관측값, 없으면 None. 캐시한다: 한 번 받아 모두에게 쓴다.
    """
    global _cache
    if not configured():
        return None
    if _cache is not None and time.monotonic() < _cache[0]:
        return _cache[1]
    _silence_httpx_request_log()
    asked_at = now_kst() if now is None else now
    weather: Weather | None = None
    try:
        with _make_client() as client:
            for base in _base_hours(asked_at):
                weather = _fetch(client, base)
                if weather is not None:
                    break
    except (httpx.HTTPError, ValueError) as exc:
        # The exception text can carry the request URL and so the key: log its type only.
        # 예외 글에는 요청 URL, 곧 키가 실릴 수 있다: 종류만 남긴다.
        log.info("weather_error", kind=type(exc).__name__)
    else:
        if weather is None:
            log.info("weather_error", kind="no_reading")
    _cache = (time.monotonic() + _keep_for(weather, asked_at), weather)
    return weather


def _readings(weather: Weather) -> str:
    parts = [f"기온 {weather.temperature:.1f}도"]
    if weather.humidity is not None:
        parts.append(f"습도 {weather.humidity}%")
    if weather.precipitation is not None:
        parts.append(_PRECIPITATION_WORDS[weather.precipitation])
    if weather.wind is not None:
        parts.append(f"바람 {weather.wind:g}m/s")
    return ", ".join(parts)


def weather_line(weather: Weather, when_to_use: str) -> str:
    """One prompt line with the reading and when the model may use it.

    관측값과, 모델이 그것을 언제 써도 되는지를 담은 프롬프트 한 줄.
    With the reading alone, 4 of 13 replies to messages that had nothing to do with the
    weather brought it up ("오 그렇구나" → "…추운 날씨에 건강 유의하시길"); with the
    sentence, 1 of 13 (live, 20 messages once each, 운하 2027-01-02).
    관측값만 주면 날씨와 상관없는 말 13개 중 4개의 답이 날씨를 끌어왔다("오 그렇구나" →
    "…추운 날씨에 건강 유의하시길"). 그 문장을 붙이면 13개 중 1개 (라이브, 말 20개를 한
    번씩, 운하 2027-01-02).
    """
    return (
        f"(지금 날씨, 기상청 관측, {PLACE} 부근 {weather.observed_at:%H:%M}: "
        f"{_readings(weather)}. {when_to_use})"
    )


def weather_material(weather: Weather) -> dict[str, Any]:
    """The reading as one more piece of web material, so a web answer can cite it.

    관측값을 웹 자료 하나로. 웹 답이 번호로 가리킬 수 있다.
    """
    return {
        "title": f"{SOURCE_NAME} ({PLACE} 부근, {weather.observed_at:%H:%M} 관측)",
        "url": SOURCE_URL,
        "text": f"{PLACE} 부근의 지금 날씨: {_readings(weather)}.",
        "date": f"{weather.observed_at:%Y-%m-%d}",
        "read": True,
        "observed": True,
    }
