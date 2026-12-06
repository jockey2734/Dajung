"""Personal page schemas (plan I-1).

개인 페이지 스키마 (계획 I-1).
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from api.app.core.config import settings


class MeUpdate(BaseModel):
    """Fields a user may change on their own account; the real name is not one.

    사용자가 자기 계정에서 바꿀 수 있는 필드. 실명은 없다.
    """

    model_config = ConfigDict(extra="forbid")

    # Blank clears it. 빈 값이면 지운다.
    nickname: str | None = Field(default=None, max_length=30)
    memory_enabled: bool | None = None

    @field_validator("nickname")
    @classmethod
    def _blank_clears(cls, value: str | None) -> str | None:
        stripped = (value or "").strip()
        return stripped or None


class MemoryOut(BaseModel):
    content: str
    updated_at: datetime | None
    enabled: bool


class MemoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str

    @field_validator("content")
    @classmethod
    def _within_limit(cls, value: str) -> str:
        # Same cap as the weekly job writes (memory_output_chars).
        # 주간 잡이 쓰는 상한과 같다 (memory_output_chars).
        stripped = value.strip()
        if len(stripped) > settings.memory_output_chars:
            raise ValueError(f"메모리는 {settings.memory_output_chars}자까지 쓸 수 있습니다.")
        return stripped
