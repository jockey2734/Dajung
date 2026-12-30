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


class FeedbackCitationOut(BaseModel):
    """One citation as the chat stored it, so the viewer can match [n] to a file.

    채팅이 저장한 인용 하나. 보기 화면이 [n]을 파일과 짝지을 수 있다.
    """

    kind: Literal["doc", "web"]
    marker: int | None = None
    source_file: str | None = None
    locator: str | None = None
    category: str | None = None
    semester: str | None = None
    snippet: str | None = None
    title: str | None = None
    url: str | None = None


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
    # "local" (the local model) or "anthropic" (paid fallback or the anthropic backend).
    # "local"(로컬 모델) 또는 "anthropic"(유료 대체나 anthropic 백엔드).
    backend: str | None
    model: str | None
    # Cited source files in marker order, without repeats.
    # 인용된 자료 파일, 마커 순서, 중복 없이.
    sources: list[str]
    # Every citation with its marker, for the [n] badges and the 근거 box (2026-12-13).
    # 마커가 붙은 모든 인용. [n] 배지와 근거 상자에 쓴다 (2026-12-13).
    citations: list[FeedbackCitationOut] = []
    # 👎 marked as dealt with; None = 미처리 (or a 👍, which never needs it).
    # 처리 표시된 👎. None이면 미처리 (👍는 처리가 필요 없다).
    resolved_at: datetime | None = None


class FeedbackListOut(BaseModel):
    items: list[FeedbackItemOut]
    total: int
    thumbs_up: int
    thumbs_down: int
    # 👎 not yet marked as dealt with — the 피드백 tab badge (2026-12-13).
    # 아직 처리 표시가 없는 👎 — 피드백 탭 배지 (2026-12-13).
    unresolved_down: int = 0


class FeedbackResolveRequest(BaseModel):
    resolved: bool


class FeedbackResolveOut(BaseModel):
    id: uuid.UUID
    resolved_at: datetime | None


class CitationFeedbackEntryOut(BaseModel):
    """One “안 맞아요” mark on a document citation, with its answer context.

    문서 인용에 대한 “안 맞아요” 표시 하나와 답 맥락.
    """

    id: uuid.UUID
    marker: int
    source_file: str
    locator: str | None = None
    category: str | None = None
    semester: str | None = None
    snippet: str | None = None
    marked_at: datetime
    rater: FeedbackRaterOut
    session_id: uuid.UUID
    message_id: uuid.UUID
    question: str | None
    answer: str


class CitationFeedbackGroupOut(BaseModel):
    source_file: str
    count: int
    entries: list[CitationFeedbackEntryOut]


class CitationFeedbackListOut(BaseModel):
    groups: list[CitationFeedbackGroupOut]
    total: int
