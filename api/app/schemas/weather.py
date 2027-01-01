"""Response schema for the weather chip (ADR-049).

날씨 칩 응답 스키마 (ADR-049).
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel

from api.app.core.weather import Precipitation


class WeatherOut(BaseModel):
    place: str
    # Shown with the numbers: the data's licence asks for its source.
    # 숫자와 함께 보인다: 자료의 이용 조건이 출처 표기다.
    source: str
    # The hour of the reading, with the KST offset.
    # 관측 시각(정시), KST 오프셋 포함.
    observed_at: datetime
    temperature: float
    humidity: int | None
    wind: float | None
    precipitation: Precipitation | None
