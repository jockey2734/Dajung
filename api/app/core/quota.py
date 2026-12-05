"""Daily question budget, counted in KST days.

KST 하루 단위로 세는 일일 질문 한도.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from api.app.core.config import settings
from api.app.db.models import Message, User

_KST = ZoneInfo("Asia/Seoul")


async def _today_user_count(session: Any, user_id: uuid.UUID) -> int:
    day_start = (
        datetime.now(_KST).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    )
    result = await session.execute(
        select(func.count())
        .select_from(Message)
        .where(
            Message.user_id == user_id,
            Message.role == "user",
            Message.created_at >= day_start,
        )
    )
    return int(result.scalar_one())


async def remaining_today(session: Any, user: User) -> int | None:
    """Questions the user has left today; None for the owner, who has no cap.

    오늘 남은 질문 수. owner는 한도가 없어 None (2026-12-05 owner 요청).
    """
    if user.role == "owner":
        return None
    return max(0, settings.daily_chat_limit - await _today_user_count(session, user.id))
