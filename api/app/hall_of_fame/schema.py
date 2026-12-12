"""Shape of data/hall_of_fame.yaml (2026-12-12).

data/hall_of_fame.yaml의 모양 (2026-12-12).

Only people who agreed are listed; the operator asks each one first. The file lives
on the server only, so names and stories never reach the repository; example.yaml
next to this module shows the format with placeholders.

동의한 사람만 올린다 — 운영자가 한 사람씩 먼저 묻는다. 파일은 서버에만 있어 이름과
이야기가 저장소에 들어가지 않는다. 형식은 이 모듈 옆 example.yaml에 자리표시로 있다.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Category = Literal["operations", "events", "tea", "culture"]
# A special mark in place of the category: who built 다정 AI, and who founded the club
# (운하 2026-12-13). Set per person in the server file, so no name sits in code.
# 분류 자리에 붙는 특별 표시: 다정 AI를 만든 사람, 동아리를 세운 사람 (운하 2026-12-13).
# 서버 파일에서 사람마다 정하므로 코드에는 이름이 없다.
Badge = Literal["creator", "founder"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Achievement(_Strict):
    label: str = Field(min_length=1, max_length=30)
    value: str = Field(min_length=1, max_length=20)

    @field_validator("value", mode="before")
    @classmethod
    def _number_as_text(cls, value: object) -> object:
        # "value: 12" reads as a number in YAML; show it as written.
        # YAML은 "value: 12"를 숫자로 읽는다 — 적힌 그대로 보인다.
        return (
            str(value) if isinstance(value, int | float) and not isinstance(value, bool) else value
        )


class Tribute(_Strict):
    quote: str = Field(min_length=1, max_length=200)
    by: str | None = Field(default=None, max_length=30)


class Link(_Strict):
    label: str = Field(min_length=1, max_length=30)
    # Our own pages or https only: never javascript: or other schemes.
    # 우리 페이지나 https만 — javascript: 같은 다른 형식은 막는다.
    href: str = Field(pattern=r"^(/|/[^/\s]\S*|https://\S+)$", max_length=300)


class Inductee(_Strict):
    name: str = Field(min_length=1, max_length=40)
    # One character for the card; the name's first character when left out.
    # 카드에 쓸 한 글자. 비우면 이름 첫 글자.
    monogram: str | None = Field(default=None, min_length=1, max_length=1)
    # 기수: the club counts members by the year they joined (2015 = 1기); the
    # semester does not matter here (운하 2026-12-12).
    # 기수: 동아리는 들어온 해로 부원을 센다 (2015 = 1기). 여기서 학기는 중요하지 않다
    # (운하 2026-12-12).
    cohort: int = Field(ge=1, le=99)
    category: Category
    title: str = Field(min_length=1, max_length=30)
    summary: str = Field(min_length=1, max_length=80)
    story: str = Field(default="", max_length=1200)
    featured: bool = False
    badge: Badge | None = None
    achievements: list[Achievement] = Field(default_factory=list, max_length=6)
    tributes: list[Tribute] = Field(default_factory=list, max_length=3)
    links: list[Link] = Field(default_factory=list, max_length=3)


class HallOfFameFile(_Strict):
    inductees: list[Inductee] = Field(default_factory=list)
