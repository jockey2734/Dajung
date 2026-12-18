"""Request and response schemas for message feedback.

메시지 피드백 요청·응답 스키마.
"""

from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field

# Cap for the optional 👎 reason box (2026-12-10).
# 선택 👎 이유 칸의 한도 (2026-12-10).
FEEDBACK_COMMENT_MAX = 500


class FeedbackRequest(BaseModel):
    rating: Literal[-1, 1]
    comment: str | None = Field(default=None, max_length=FEEDBACK_COMMENT_MAX)


class FeedbackResponse(BaseModel):
    message_id: uuid.UUID
    rating: Literal[-1, 1]
    comment: str | None


class CitationFeedbackOut(BaseModel):
    message_id: uuid.UUID
    marker: int
