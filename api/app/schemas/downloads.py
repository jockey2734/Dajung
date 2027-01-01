"""Shared files, the admin picker and the download log (ADR-042).

공유 파일, 관리 화면 선택기, 내려받기 기록 (ADR-042).
"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class SharedFileOut(BaseModel):
    """One shared file as 집행부 see it: name, kind and size, never the server path.

    집행부에게 보이는 공유 파일 하나: 이름·형식·크기. 서버 경로는 보내지 않는다.
    """

    id: uuid.UUID
    name: str
    note: str | None
    ext: str
    size: int
    has_thumbnail: bool
    created_at: datetime


class SharedFileListOut(BaseModel):
    files: list[SharedFileOut]


class BudgetFileOut(BaseModel):
    """One budget original for 기획부 and 총무부 (운하 2027-01-01).

    기획부와 총무부가 보는 예산·회계 원본 하나 (운하 2027-01-01).
    """

    id: str
    name: str
    category: str
    semester: str | None
    size: int


class BudgetFileListOut(BaseModel):
    files: list[BudgetFileOut]


class SharedFileCreate(BaseModel):
    path: str = Field(min_length=1, max_length=1024)
    note: str | None = Field(default=None, max_length=200)


class AdminSharedFileOut(BaseModel):
    """A shared file for the owner and 회장, with its path and whether it still exists.

    owner와 회장이 보는 공유 파일: 경로와 아직 있는지까지.
    """

    id: uuid.UUID
    name: str
    path: str
    note: str | None
    ext: str
    size: int | None
    available: bool
    added_by: str
    created_at: datetime


class AdminSharedFileListOut(BaseModel):
    files: list[AdminSharedFileOut]


class BrowseFileOut(BaseModel):
    name: str
    path: str
    ext: str
    size: int
    category: str
    tags: list[str]
    shared_id: uuid.UUID | None
    # False when only 회장 may share it and the viewer is not 회장.
    # 회장만 공유할 수 있는데 보는 사람이 회장이 아니면 False.
    can_share: bool = True


class BrowseOut(BaseModel):
    path: str
    folders: list[str]
    files: list[BrowseFileOut]


class DownloadLogEntryOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    kind: str
    file_name: str
    user_name: str
    user_email: str
    user_role: str


class DownloadLogOut(BaseModel):
    entries: list[DownloadLogEntryOut]
