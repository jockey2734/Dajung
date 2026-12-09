"""Response schemas for the owner's feedback viewer (2026-12-10).

운영자 피드백 보기 응답 스키마 (2026-12-10).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class FeedbackRaterOut(BaseModel):
    id: uuid.UUID
    name: str
    nickname: str | None
    role: str


class FeedbackItemOut(BaseModel):
    id: uuid.UUID
    rating: Literal[-1, 1]
    comment: str | None
    rated_at: datetime
    rater: FeedbackRaterOut
    session_id: uuid.UUID
    message_id: uuid.UUID
    # The user turn just before the answer; None if it was deleted.
    # 답 바로 앞 사용자 턴. 지워졌으면 None.
    question: str | None
    answer: str
    answer_status: str
    answered_at: datetime
    route: str | None
    # "local" (qwen) or "anthropic" (paid fallback or the anthropic backend).
    # "local"(qwen) 또는 "anthropic"(유료 대체나 anthropic 백엔드).
    backend: str | None
    model: str | None
    # Cited source files in marker order, without repeats.
    # 인용된 자료 파일, 마커 순서, 중복 없이.
    sources: list[str]


class FeedbackListOut(BaseModel):
    items: list[FeedbackItemOut]
    total: int
    thumbs_up: int
    thumbs_down: int
