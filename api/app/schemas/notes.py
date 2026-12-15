"""Curated notes editor API schemas (ADR-036).

정리 자료 웹 편집 API 스키마 (ADR-036).
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

IndexStatus = Literal["pending", "done", "failed"]
VersionKind = Literal["save", "create", "restore", "server_edit"]


class NoteOut(BaseModel):
    doc_id: str
    folder: str
    name: str
    semester: str
    body: str
    content_hash: str
    restricted: bool
    # The last web save, or null when the file was changed by hand on the server since.
    # 마지막 웹 저장. 그 뒤 서버에서 손으로 고쳤으면 null.
    saved_at: datetime | None
    saved_by_name: str | None
    index_status: IndexStatus | None
    # False for research notes (tea, coffee, equipment) unless the viewer is the owner.
    # 연구 노트(차·커피·다구)는 owner가 아니면 False.
    can_edit: bool
    can_restore: bool
    can_hide: bool
    can_see_hidden: bool


class NoteUpdate(BaseModel):
    base_hash: str
    body: str
    semester: str = ""


class NoteCreate(BaseModel):
    folder: str
    name: str
    body: str
    semester: str = ""


class NoteVersionSummary(BaseModel):
    version_id: str
    saved_at: datetime
    saved_by_name: str | None
    kind: VersionKind
    restored_from: str | None
    hidden: bool


class NoteVersionOut(BaseModel):
    version_id: str
    saved_at: datetime
    saved_by_name: str | None
    kind: VersionKind
    semester: str
    body: str
