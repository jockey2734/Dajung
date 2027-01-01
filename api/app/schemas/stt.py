"""Speech input response models (ADR-046).

음성 입력 응답 모델 (ADR-046).
"""

from __future__ import annotations

from pydantic import BaseModel


class SttStatusOut(BaseModel):
    """Whether voice input is on for this account, and its limits.

    이 계정에서 음성 입력이 켜졌는지와 그 한도.
    """

    enabled: bool
    languages: list[str]
    max_seconds: int
    # Conversions left today; None = no limit.
    # 오늘 남은 변환 수. None = 한도 없음.
    left_today: int | None


class SttOut(BaseModel):
    """What was heard, for the chat box.

    입력창에 넣을, 들은 글.
    """

    text: str
    lang: str
    duration_s: float
