"""Invitation administration API schemas.

통과번호 관리 API 스키마.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class InvitationCreateRequest(BaseModel):
    # staff = 집행부 (1–14 days), member = 일반 부원 (1–30 days), ADR-034.
    # staff = 집행부(1–14일), member = 일반 부원(1–30일), ADR-034.
    role: Literal["staff", "member"]
    note: str | None = Field(default=None, max_length=1000)
    days: int = 7


class InvitationSignupOut(BaseModel):
    name: str
    nickname: str | None


class InvitationOut(BaseModel):
    id: uuid.UUID
    role: str
    note: str | None
    expires_at: datetime
    status: Literal["활성", "만료", "사용됨"]
    used_at: datetime | None
    # Accounts that signed up with this code (reusable codes, ADR-034).
    # 이 코드로 가입한 계정 수 (재사용 코드, ADR-034).
    signups: int
    # Who signed up, oldest first, deleted accounts left out (운하 2026-12-13).
    # 가입한 계정, 먼저 가입한 순, 삭제된 계정 제외 (운하 2026-12-13).
    signup_names: list[InvitationSignupOut] = []


class InvitationCreatedOut(BaseModel):
    id: uuid.UUID
    code: str
    role: str
    note: str | None
    expires_at: datetime
