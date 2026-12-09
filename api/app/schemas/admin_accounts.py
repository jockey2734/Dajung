"""Account administration API schemas.

계정 관리 API 스키마.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class AdminUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    nickname: str | None = None
    email: EmailStr
    title: str | None
    role: str
    status: str
    expires_at: datetime | None
    last_seen_at: datetime | None
    must_change_password: bool
    can_edit_pantry: bool = False


class AdminUserUpdate(BaseModel):
    # Owner only: fixes a typo in the real name (owner, 2026-12-06).
    # owner 전용: 실명 오타를 고친다 (운하, 2026-12-06).
    name: str | None = Field(default=None, max_length=100)
    expires_at: datetime | None = None
    status: Literal["active", "suspended"] | None = None
    title: str | None = Field(default=None, max_length=50)
    # Members only: lets one member edit the pantry (ADR-034).
    # 일반 부원 전용: 그 부원이 재고를 편집하게 한다 (ADR-034).
    can_edit_pantry: bool | None = None


class RoleChangeRequest(BaseModel):
    # staff = make 집행부, member = make 일반 부원 (ADR-034).
    # staff = 집행부로 지정, member = 일반 부원으로 변경 (ADR-034).
    role: Literal["staff", "member"]
    # Promotion only; omitted = 7 months from now.
    # 승격 때만. 생략하면 지금부터 7개월.
    expires_at: datetime | None = None


class TemporaryPasswordOut(BaseModel):
    user_id: uuid.UUID
    temporary_password: str
