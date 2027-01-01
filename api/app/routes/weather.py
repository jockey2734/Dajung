"""The weather chip in the top bar: the latest 기상청 reading at 명륜 (ADR-049).

위쪽 막대의 날씨 칩: 명륜의 가장 최근 기상청 관측값 (ADR-049).
Every signed-in role reads it. The reading is the same for everyone and is cached in
core/weather, so this never calls 기상청 per visitor.
로그인한 모든 역할이 읽는다. 관측값은 모두에게 같고 core/weather에 캐시되므로, 방문자마다
기상청을 부르지 않는다.
"""

from __future__ import annotations

from fastapi import APIRouter
from starlette.concurrency import run_in_threadpool

from api.app.core.deps import CurrentUser
from api.app.core.weather import PLACE, SOURCE_NAME, current_weather
from api.app.schemas.weather import WeatherOut

router = APIRouter(prefix="/weather", tags=["weather"])


@router.get("")
async def get_weather(current: CurrentUser) -> WeatherOut | None:
    """The reading, or null when there is none: the chip is then not shown.

    관측값. 없으면 null이고, 그때 칩은 보이지 않는다.
    """
    weather = await run_in_threadpool(current_weather)
    if weather is None:
        return None
    return WeatherOut(
        place=PLACE,
        source=SOURCE_NAME,
        observed_at=weather.observed_at,
        temperature=weather.temperature,
        humidity=weather.humidity,
        wind=weather.wind,
        precipitation=weather.precipitation,
    )
