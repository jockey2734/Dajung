"""Response schema for follow-up question chips.

후속 질문 칩 응답 스키마.
"""

from __future__ import annotations

import uuid

from pydantic import BaseModel


class FollowUpsOut(BaseModel):
    message_id: uuid.UUID
    questions: list[str]
