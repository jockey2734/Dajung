"""Response schemas for the owner's chat viewer (2026-12-10).

운영자 대화 보기 응답 스키마 (2026-12-10).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from api.app.schemas.admin_feedback import FeedbackCitationOut, FeedbackRaterOut


class ChatSummaryOut(BaseModel):
    id: uuid.UUID
    title: str
    # "deleted" chats are hidden from their owner but kept (soft delete).
    # "deleted" 대화는 주인에게서만 숨겨지고 남아 있다 (soft delete).
    status: str
    message_count: int
    created_at: datetime
    last_message_at: datetime | None
    user: FeedbackRaterOut


class ChatListOut(BaseModel):
    items: list[ChatSummaryOut]
    total: int


class ChatMessageOut(BaseModel):
    id: uuid.UUID
    role: str
    content: str
    status: str
    created_at: datetime
    route: str | None
    backend: str | None
    model: str | None
    sources: list[str]
    # Same shape as the feedback tab's, so the answer renders like chat with its markers.
    # 피드백 탭과 같은 모양이라 답을 인용 번호까지 채팅처럼 그린다.
    citations: list[FeedbackCitationOut] = []
    attachments: list[str]
    rating: Literal[-1, 1] | None
    rating_comment: str | None


class ChatDetailOut(BaseModel):
    chat: ChatSummaryOut
    messages: list[ChatMessageOut]
