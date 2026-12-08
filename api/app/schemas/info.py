"""Current-info API schemas (ADR-035). Limits are checked in info/service.py.

현재 정보 API 스키마 (ADR-035). 한도 검사는 info/service.py에서 한다.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

IndexStatus = Literal["pending", "done", "failed"]


class InfoSectionIn(BaseModel):
    title: str
    body: str = ""


class InfoSectionOut(BaseModel):
    title: str
    body: str
    # None before the first save.
    # 첫 저장 전에는 None.
    changed_on: str | None


class InfoOut(BaseModel):
    version_id: uuid.UUID | None
    seq: int | None
    sections: list[InfoSectionOut]
    saved_at: datetime | None
    saved_by_name: str | None
    index_status: IndexStatus | None
    can_restore: bool


class InfoUpdate(BaseModel):
    # The version this edit started from; None when nothing was saved yet.
    # 이 편집이 시작한 판. 아직 저장된 게 없으면 None.
    base_version_id: uuid.UUID | None
    sections: list[InfoSectionIn]


class InfoVersionSummary(BaseModel):
    version_id: uuid.UUID
    seq: int
    saved_at: datetime
    saved_by_name: str | None
    titles: list[str]
    restored_from: uuid.UUID | None


class InfoVersionOut(BaseModel):
    version_id: uuid.UUID
    seq: int
    saved_at: datetime
    saved_by_name: str | None
    sections: list[InfoSectionOut]
    restored_from: uuid.UUID | None
