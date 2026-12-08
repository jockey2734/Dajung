"""Daily question budget, counted in KST days, with the admin quota controls.

KST 하루 단위로 세는 일일 질문 한도와 관리자 한도 조절.

Which limit applies, first match wins (owner decision 2026-12-08):
club-wide switch off → no limit; owner or the account's no-limit switch → no
limit; the account's own number → that number; otherwise the role default.
"Used today" counts from the latest of KST midnight, the account's reset and
the reset-everyone time. A failed answer never counts (ADR-033).

어떤 한도가 적용되나 (먼저 맞는 것, 운하 결정 2026-12-08): 전체 끔 → 없음;
owner 또는 계정 무제한 → 없음; 계정 개인 숫자 → 그 숫자; 그 외 역할 기본.
"오늘 사용"은 KST 자정·계정 초기화·전체 초기화 중 가장 늦은 시각부터 센다.
실패한 답은 세지 않는다 (ADR-033).
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import aliased

from api.app.core.roles import OWNER, daily_limit
from api.app.db.models import Message, QuotaSettings, User

_KST = ZoneInfo("Asia/Seoul")

LimitSource = Literal["global_off", "unlimited", "custom", "role"]


@dataclass(frozen=True)
class QuotaState:
    """Club-wide quota switches, read once per request.

    요청마다 한 번 읽는 동아리 전체 한도 스위치.
    """

    limits_enabled: bool = True
    reset_all_at: datetime | None = None


@dataclass(frozen=True)
class QuotaStatus:
    """One account's limit, questions used today and questions left (None = no limit).

    계정 하나의 한도, 오늘 쓴 질문 수, 남은 질문 수 (None = 한도 없음).
    """

    limit: int | None
    used: int
    remaining: int | None


def _aware(moment: datetime) -> datetime:
    # SQLite hands timestamps back without a zone; they are stored in UTC.
    # SQLite는 시간대 없이 돌려준다. 저장은 UTC다.
    return moment if moment.tzinfo is not None else moment.replace(tzinfo=UTC)


def _kst_day_start() -> datetime:
    return datetime.now(_KST).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


async def load_quota_state(session: Any) -> QuotaState:
    """Read the club-wide switches; defaults when the row was never written.

    전체 스위치를 읽는다. 행이 아직 없으면 기본값.
    """
    row = await session.get(QuotaSettings, 1)
    if row is None:
        return QuotaState()
    return QuotaState(limits_enabled=row.limits_enabled, reset_all_at=row.reset_all_at)


def limit_source(user: User, state: QuotaState) -> LimitSource:
    """Name the rule that decides this account's limit.

    이 계정의 한도를 정하는 규칙 이름.
    """
    if not state.limits_enabled:
        return "global_off"
    if user.role == OWNER or user.quota_unlimited:
        return "unlimited"
    if user.daily_limit_override is not None:
        return "custom"
    return "role"


def effective_limit(user: User, state: QuotaState) -> int | None:
    """Questions per day for this account; None means no limit.

    이 계정의 하루 질문 수. None이면 한도 없음.
    """
    source = limit_source(user, state)
    if source == "custom":
        return user.daily_limit_override
    if source == "role":
        return daily_limit(user.role)
    return None


def count_start(user: User, state: QuotaState) -> datetime:
    """The moment from which today's questions count for this account.

    이 계정의 오늘 질문을 세기 시작하는 시각.
    """
    starts = [_kst_day_start()]
    starts += [_aware(m) for m in (state.reset_all_at, user.quota_reset_at) if m is not None]
    return max(starts)


async def usage_today(
    session: Any, users: Sequence[User], state: QuotaState
) -> dict[uuid.UUID, int]:
    """Count today's questions for many accounts in one query.

    여러 계정의 오늘 질문 수를 쿼리 한 번으로 센다.
    """
    if not users:
        return {}
    starts = {user.id: count_start(user, state) for user in users}
    answer = aliased(Message)
    rows = await session.execute(
        select(Message.user_id, Message.created_at)
        .select_from(Message)
        .outerjoin(
            answer,
            and_(
                answer.session_id == Message.session_id,
                answer.sequence_no == Message.sequence_no + 1,
            ),
        )
        .where(
            Message.user_id.in_(list(starts)),
            Message.role == "user",
            Message.created_at >= min(starts.values()),
            # A failed answer is free: the model failed, not the user (ADR-033).
            # 실패한 답은 세지 않는다: 실패한 건 모델이지 사용자가 아니다 (ADR-033).
            or_(answer.id.is_(None), answer.status != "failed"),
        )
    )
    counts = dict.fromkeys(starts, 0)
    for user_id, created_at in rows:
        if _aware(created_at) >= starts[user_id]:
            counts[user_id] += 1
    return counts


async def quota_status(session: Any, user: User) -> QuotaStatus:
    """This account's limit, use and remainder right now.

    지금 이 계정의 한도·사용·남은 수.
    """
    state = await load_quota_state(session)
    limit = effective_limit(user, state)
    used = (await usage_today(session, [user], state))[user.id]
    remaining = None if limit is None else max(0, limit - used)
    return QuotaStatus(limit=limit, used=used, remaining=remaining)


async def remaining_today(session: Any, user: User) -> int | None:
    """Questions the user has left today; None when no limit applies.

    오늘 남은 질문 수. 한도가 적용되지 않으면 None.
    """
    return (await quota_status(session, user)).remaining
