"""Activity log request/response schemas (ADR-039).

활동 기록 요청/응답 스키마 (ADR-039).
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from api.app.activities.vocab import MAX_TASTES, MAX_TEAS, ActivityKind, Taste, TeaFamily


class ActivityTeaIn(BaseModel):
    # Pick from 찻장 (id + its name) or type a name; family colours the cup on the page.
    # 찻장에서 고르거나(id + 이름) 직접 적는다. family로 화면의 찻잔 색이 정해진다.
    pantry_item_id: uuid.UUID | None = None
    name: str = Field(min_length=1, max_length=100)
    family: TeaFamily

    @field_validator("name")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("차 이름을 적어 주세요.")
        return value


class ActivityIn(BaseModel):
    start_date: date
    end_date: date | None = None
    kind: ActivityKind
    title: str = Field(min_length=1, max_length=60)
    place: str | None = Field(None, max_length=60)
    attendees: int | None = Field(None, ge=0, le=300)
    note: str | None = Field(None, max_length=2000)
    tastes: list[Taste] = Field(default_factory=list, max_length=MAX_TASTES)
    teas: list[ActivityTeaIn] = Field(default_factory=list, max_length=MAX_TEAS)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("제목을 적어 주세요.")
        return value

    @field_validator("place", "note")
    @classmethod
    def _blank_to_none(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("tastes")
    @classmethod
    def _unique_tastes(cls, value: list[Taste]) -> list[Taste]:
        # Keep the first of any repeat, in the order picked.
        # 겹치면 처음 것만, 고른 순서대로 둔다.
        return list(dict.fromkeys(value))

    @model_validator(mode="after")
    def _dates(self) -> ActivityIn:
        if self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("끝나는 날이 시작하는 날보다 빠릅니다.")
        if self.end_date == self.start_date:
            self.end_date = None
        return self


class ActivityTeaOut(BaseModel):
    pantry_item_id: uuid.UUID | None
    name: str
    family: TeaFamily
    # Whether the linked 찻장 item still exists (the web links the chip only then).
    # 연결된 찻장 품목이 아직 있는지 (있을 때만 웹이 칩을 링크로 만든다).
    in_pantry: bool


class ActivityOut(BaseModel):
    id: uuid.UUID
    start_date: date
    end_date: date | None
    semester: str
    kind: ActivityKind
    title: str
    place: str | None
    attendees: int | None
    note: str | None
    tastes: list[Taste]
    teas: list[ActivityTeaOut]
    created_at: datetime
    updated_at: datetime


class ActivityListResponse(BaseModel):
    activities: list[ActivityOut]


class ActivityResponse(BaseModel):
    activity: ActivityOut


class SemestersResponse(BaseModel):
    # Newest first; the current semester is always included so staff can start it.
    # 최신 학기부터. 집행부가 새로 시작할 수 있게 지금 학기는 늘 들어간다.
    semesters: list[str]
    current: str
