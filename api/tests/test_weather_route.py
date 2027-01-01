"""GET /weather: the reading for the top-bar chip (ADR-049).

GET /weather: 위쪽 막대 칩의 관측값 (ADR-049).
"""

from __future__ import annotations

from datetime import datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.clock import KST
from api.app.core.security import create_access_token, hash_password
from api.app.core.weather import Precipitation, Weather
from api.app.db.models import User
from api.app.routes import weather as weather_route
from api.tests.conftest import ApiHarness


async def _headers(factory: async_sessionmaker[AsyncSession], role: str) -> dict[str, str]:
    user = User(
        email=f"{role}@example.com",
        password_hash=hash_password("pw12345678"),
        name=f"{role} 이름",
        role=role,
        status="active",
        profile={},
    )
    async with factory() as session:
        session.add(user)
        await session.commit()
    return {"Authorization": f"Bearer {create_access_token(user.id, user.email, user.role)}"}


async def test_a_member_reads_the_reading_with_its_source(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, _ = api_harness
    reading = Weather(datetime(2027, 1, 2, 6, 0, tzinfo=KST), -9.8, 60, 1.0, Precipitation.NONE)
    monkeypatch.setattr(weather_route, "current_weather", lambda: reading)

    response = await client.get("/weather", headers=await _headers(factory, "member"))

    assert response.status_code == 200
    assert response.json() == {
        "place": "성균관대 명륜",
        "source": "기상청 초단기실황",
        "observed_at": "2027-01-02T06:00:00+09:00",
        "temperature": -9.8,
        "humidity": 60,
        "wind": 1.0,
        "precipitation": "none",
    }


async def test_no_reading_is_null(api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch) -> None:
    client, factory, _ = api_harness
    monkeypatch.setattr(weather_route, "current_weather", lambda: None)
    response = await client.get("/weather", headers=await _headers(factory, "staff"))
    assert response.status_code == 200
    assert response.json() is None


async def test_the_weather_needs_a_sign_in(api_harness: ApiHarness) -> None:
    client, _, _ = api_harness
    assert (await client.get("/weather")).status_code == 401
