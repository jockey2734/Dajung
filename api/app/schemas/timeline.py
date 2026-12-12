"""Response schema for the club history timeline (2026-12-12).

동아리 연혁 타임라인 응답 스키마 (2026-12-12).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel


class PresidentTermOut(BaseModel):
    name: str
    # Semesters as "YYYY-1" or "YYYY-2"; end is None while in office.
    # 학기 "YYYY-1"/"YYYY-2". 재임 중이면 end는 None.
    start: str
    end: str | None


class TimelineEventOut(BaseModel):
    # "YYYY", "YYYY-MM" or "YYYY-MM-DD", as precise as known.
    # 아는 만큼의 날짜: "YYYY", "YYYY-MM", "YYYY-MM-DD".
    date: str
    year: int
    title: str
    kind: Literal["milestone", "activity"]
    description: str


class TimelineOut(BaseModel):
    founded: int | None
    presidents: list[PresidentTermOut]
    events: list[TimelineEventOut]
