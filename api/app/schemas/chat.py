"""Chat stream, session history, and file-list schemas.

채팅 스트림·세션 이력·파일 목록 스키마.
Contract: serving-plan §1·§4 + webapp-plan §5·§7.
계약: serving-plan §1·§4 + webapp-plan §5·§7.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints


class ChatStreamRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    route: Literal["auto", "knowledge", "handover"] = "auto"
    mode: Literal["rag", "web", "plain"] = "rag"
    # Continue an existing session; omit to start a new one (webapp-plan §7).
    # 기존 세션 이어가기. 생략하면 신규 생성 (webapp-plan §7).
    session_id: uuid.UUID | None = None
    # Accepted in S1, activated in S2.
    # S1에서 필드만 수용하고, S2에서 실제로 사용한다.
    attachment_ids: list[uuid.UUID] = Field(default_factory=list)


class SessionSummary(BaseModel):
    id: uuid.UUID
    title: str
    last_message_at: datetime | None
    message_count: int
    # An answer in this session is still being written (sidebar mark).
    # 이 세션의 답이 아직 작성 중이다 (사이드바 표시).
    answering: bool = False


# The session title column holds 100 characters.
# 세션 제목 열은 100자까지다.
SESSION_TITLE_MAX = 100


class SessionRename(BaseModel):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=SESSION_TITLE_MAX)
    ]


class SessionTitleOut(BaseModel):
    id: uuid.UUID
    title: str


class SessionListResponse(BaseModel):
    sessions: list[SessionSummary]
    # Questions left today (the composer's counter); null = no cap (owner).
    # 오늘 남은 질문 수 (입력창 표시). null = 한도 없음 (owner).
    remaining: int | None


class MessageOut(BaseModel):
    id: uuid.UUID
    role: str
    content: str
    # completed | streaming (answer still being written) | failed.
    # completed | streaming (답 작성 중) | failed.
    status: str = "completed"
    metadata: dict[str, Any]
    created_at: datetime
    my_feedback: Literal[-1, 1] | None = None
    # Markers of this answer's document citations that the current user marked “안 맞아요”.
    # 현재 사용자가 “안 맞아요”로 표시한 이 답의 문서 인용 marker.
    citation_feedback_markers: list[int] = []


class SessionDetailResponse(BaseModel):
    id: uuid.UUID
    title: str
    messages: list[MessageOut]


# Upper bound for one export request.
# 한 번에 내보내는 대화 수의 상한.
MAX_EXPORT_SESSIONS = 200


# File formats an export can be asked in (운하 2027-01-01).
# 내보내기를 요청할 수 있는 파일 형식 (운하 2027-01-01).
ExportFormat = Literal["md", "docx", "pdf"]


class SessionExportRequest(BaseModel):
    session_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_EXPORT_SESSIONS)
    format: ExportFormat = "md"


# Upper bound for the messages picked in one conversation.
# 대화 하나에서 골라 내보내는 메시지 수의 상한.
MAX_EXPORT_MESSAGES = 1000


class MessageExportRequest(BaseModel):
    """Messages picked inside one conversation, and the file format (운하 2027-01-01).

    대화 하나 안에서 고른 메시지와 파일 형식 (운하 2027-01-01).
    """

    message_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_EXPORT_MESSAGES)
    format: ExportFormat = "md"


class FileEntry(BaseModel):
    doc_id: str
    source_file: str
    doc_type: str
    semester: str | None
    restricted: bool
    chunk_count: int
    curated: bool = False
    minutes_id: str | None = None


class FileListResponse(BaseModel):
    files: list[FileEntry]


class FilePreviewChunk(BaseModel):
    index: int
    locator: str | None
    text: str
    # What this piece is within the document, written at ingest; None when the model
    # part of its header failed (운하 2027-01-01).
    # 이 조각이 문서에서 어떤 부분인지 ingest 때 쓴 문장. 헤더의 모델 부분이 실패했으면
    # None (운하 2027-01-01).
    context: str | None = None


class FilePreviewResponse(BaseModel):
    """One file for the 자료 preview panel; locked = name and kind only.

    자료 미리 보기 창의 파일 하나. locked면 이름·종류만.
    """

    doc_id: str
    source_file: str
    doc_type: str
    semester: str | None
    restricted: bool
    curated: bool
    locked: bool
    description: str | None
    chunks: list[FilePreviewChunk]
    # The original can be downloaded (ADR-042): not locked, not a curated note, on disk.
    # 원본을 내려받을 수 있다 (ADR-042): 잠기지 않았고, 정리 노트가 아니고, 디스크에 있다.
    downloadable: bool = False
    file_size: int | None = None


class PrivacyConsentRequest(BaseModel):
    version: str = Field(min_length=1, max_length=50)


class PrivacyConsentResponse(BaseModel):
    consented: bool
    version: str | None
