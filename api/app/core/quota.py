"""Daily question budget, counted in KST days.

KST 하루 단위로 세는 일일 질문 한도.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import aliased

from api.app.core.roles import daily_limit
from api.app.db.models import Message, User

_KST = ZoneInfo("Asia/Seoul")


async def _today_user_count(session: Any, user_id: uuid.UUID) -> int:
    day_start = (
        datetime.now(_KST).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    )
    answer = aliased(Message)
    result = await session.execute(
        select(func.count())
        .select_from(Message)
        .outerjoin(
            answer,
            and_(
                answer.session_id == Message.session_id,
                answer.sequence_no == Message.sequence_no + 1,
            ),
        )
        .where(
            Message.user_id == user_id,
            Message.role == "user",
            Message.created_at >= day_start,
            # A failed answer is free: the model failed, not the user (ADR-033).
            # 실패한 답은 세지 않는다: 실패한 건 모델이지 사용자가 아니다 (ADR-033).
            or_(answer.id.is_(None), answer.status != "failed"),
        )
    )
    return int(result.scalar_one())


async def remaining_today(session: Any, user: User) -> int | None:
    """Questions the user has left today; None for roles without a cap.

    오늘 남은 질문 수. 한도가 없는 역할(owner·회장)은 None.
    """
    limit = daily_limit(user.role)
    if limit is None:
        return None
    return max(0, limit - await _today_user_count(session, user.id))
