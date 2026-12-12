"""Response schema for the 명예의 전당 (2026-12-12).

명예의 전당 응답 스키마 (2026-12-12).
"""

from __future__ import annotations

from pydantic import BaseModel

from api.app.hall_of_fame.schema import Inductee


class InducteeOut(Inductee):
    # Always filled: the file's monogram, or the name's first character.
    # 늘 채워진다: 파일의 모노그램, 없으면 이름 첫 글자.
    monogram: str


class HallOfFameOut(BaseModel):
    inductees: list[InducteeOut]
