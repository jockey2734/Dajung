"""Admin quota-control API schemas.

관리자 한도 조절 API 스키마.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from api.app.core.quota import LimitSource


class QuotaUserOut(BaseModel):
    user_id: uuid.UUID
    name: str
    nickname: str | None
    role: str
    status: str
    used_today: int
    # None = no limit applies; `source` says why.
    # None이면 한도 없음. 이유는 `source`.
    limit: int | None
    remaining: int | None
    source: LimitSource
    unlimited: bool
    daily_limit_override: int | None


class QuotaOverviewOut(BaseModel):
    limits_enabled: bool
    reset_all_at: datetime | None
    users: list[QuotaUserOut]
    # Each role's default daily questions from server config; None = no cap.
    # Shown read-only in the admin tab (운하 2026-12-13), so it always matches live.
    # 서버 설정에서 온 역할별 기본 하루 질문 수. None이면 한도 없음.
    # 관리 탭에 읽기 전용으로 보여 (운하 2026-12-13) 늘 실제 값과 같다.
    role_limits: dict[str, int | None]


class QuotaSettingsUpdate(BaseModel):
    limits_enabled: bool


class QuotaUserUpdate(BaseModel):
    unlimited: bool
    # None = back to the role default.
    # None이면 역할 기본으로 되돌린다.
    daily_limit: int | None = Field(default=None, ge=1, le=999)
