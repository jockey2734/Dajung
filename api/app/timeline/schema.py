"""Shape of data/timeline.yaml: president terms and dated events (2026-12-12).

data/timeline.yaml의 모양: 회장 임기와 날짜가 붙은 사건 (2026-12-12).

The file lives on the server only (data/ is not committed), so names stay out of the
repository; example.yaml next to this module shows the format with placeholders.

파일은 서버에만 있다 (data/는 커밋하지 않음) — 이름이 저장소에 들어가지 않는다. 형식은
이 모듈 옆 example.yaml에 자리표시 이름으로 보인다.
"""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# A semester is "YYYY-1" (spring) or "YYYY-2" (fall).
# 학기는 "YYYY-1"(1학기) 또는 "YYYY-2"(2학기).
SEMESTER_PATTERN = r"^\d{4}-[12]$"
# Dates are as precise as known: "YYYY", "YYYY-MM" or "YYYY-MM-DD".
# 날짜는 아는 만큼: "YYYY", "YYYY-MM", "YYYY-MM-DD".
DATE_PATTERN = r"^\d{4}(-\d{2}(-\d{2})?)?$"


class PresidentTerm(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    name: str = Field(min_length=1, max_length=40)
    start: str = Field(alias="from", pattern=SEMESTER_PATTERN)
    # None while the president is still in office.
    # 아직 회장이면 None.
    end: str | None = Field(default=None, alias="to", pattern=SEMESTER_PATTERN)

    @model_validator(mode="after")
    def _start_not_after_end(self) -> PresidentTerm:
        if self.end is not None and self.end < self.start:
            raise ValueError("to must not be before from")
        return self


class TimelineEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str = Field(pattern=DATE_PATTERN)
    title: str = Field(min_length=1, max_length=60)
    # milestone: a big moment, drawn as a dot on the overview graph; activity: card only.
    # milestone: 큰 사건, 요약 그래프에 점으로; activity: 카드에만.
    kind: Literal["milestone", "activity"] = "activity"
    description: str = Field(default="", max_length=400)

    @field_validator("date", mode="before")
    @classmethod
    def _as_text(cls, value: object) -> object:
        # YAML reads an unquoted 2020-10-28 as a date and 2015 as a number; accept both.
        # YAML은 따옴표 없는 2020-10-28을 날짜로, 2015를 숫자로 읽는다 — 둘 다 받는다.
        if isinstance(value, date | int) and not isinstance(value, bool):
            return value.isoformat() if isinstance(value, date) else str(value)
        return value

    @field_validator("date")
    @classmethod
    def _real_date(cls, value: str) -> str:
        parts = [int(part) for part in value.split("-")]
        year, month, day = (
            parts[0],
            parts[1] if len(parts) > 1 else 1,
            parts[2] if len(parts) > 2 else 1,
        )
        date(year, month, day)
        return value

    @property
    def year(self) -> int:
        return int(self.date[:4])


class TimelineFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    founded: int = Field(ge=1900, le=2100)
    presidents: list[PresidentTerm] = Field(default_factory=list)
    events: list[TimelineEvent] = Field(default_factory=list)
