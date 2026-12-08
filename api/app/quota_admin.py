"""Admin quota controls: the club-wide switch, resets and per-account limits.

관리자 한도 조절: 전체 스위치, 초기화, 계정별 한도.

Every change is logged with the acting admin; there is no audit table
(owner decision 2026-12-08). The owner account has no limit, so it can be
neither limited nor reset.

모든 변경은 실행한 관리자와 함께 로그로 남는다. 감사 테이블은 없다 (운하 결정
2026-12-08). owner 계정은 한도가 없으므로 한도 설정·초기화 대상이 아니다.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.logging import get_logger
from api.app.core.quota import (
    LimitSource,
    QuotaState,
    effective_limit,
    limit_source,
    load_quota_state,
    usage_today,
)
from api.app.core.roles import OWNER
from api.app.db.models import QuotaSettings, User

log = get_logger(__name__)


class QuotaTargetNotFoundError(LookupError):
    """The account does not exist or was deleted.

    계정이 없거나 삭제되었다.
    """


class QuotaTargetError(ValueError):
    """The account cannot take a limit (the owner).

    한도를 둘 수 없는 계정이다 (owner).
    """


@dataclass(frozen=True)
class QuotaRow:
    user: User
    used: int
    limit: int | None
    source: LimitSource


@dataclass(frozen=True)
class QuotaOverview:
    state: QuotaState
    rows: list[QuotaRow]


async def quota_overview(session: AsyncSession) -> QuotaOverview:
    """Every non-deleted account with today's use and its effective limit.

    삭제되지 않은 모든 계정의 오늘 사용 수와 실효 한도.
    """
    state = await load_quota_state(session)
    users = list(
        (
            await session.execute(
                select(User)
                .where(User.status != "deleted")
                .order_by(User.created_at.asc(), User.id.asc())
            )
        ).scalars()
    )
    used = await usage_today(session, users, state)
    rows = [
        QuotaRow(user, used[user.id], effective_limit(user, state), limit_source(user, state))
        for user in users
    ]
    return QuotaOverview(state=state, rows=rows)


async def _settings_row(session: AsyncSession) -> QuotaSettings:
    row = await session.get(QuotaSettings, 1)
    if row is None:
        row = QuotaSettings(id=1)
        session.add(row)
    return row


async def set_limits_enabled(session: AsyncSession, *, actor: User, enabled: bool) -> None:
    """Turn daily limits on or off for everyone.

    모두의 하루 한도를 켜거나 끈다.
    """
    row = await _settings_row(session)
    row.limits_enabled = enabled
    row.updated_by = actor.id
    await session.commit()
    log.info("quota_limits_switched", limits_enabled=enabled, actor_id=str(actor.id))


async def reset_everyone(session: AsyncSession, *, actor: User) -> None:
    """Give every account its full questions back for the rest of today.

    모든 계정에 오늘 남은 시간 동안 질문 수를 다시 채워 준다.
    """
    row = await _settings_row(session)
    row.reset_all_at = datetime.now(UTC)
    row.updated_by = actor.id
    await session.commit()
    log.info("quota_reset_all", actor_id=str(actor.id))


async def _target(session: AsyncSession, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None or user.status == "deleted":
        raise QuotaTargetNotFoundError(str(user_id))
    if user.role == OWNER:
        raise QuotaTargetError("owner 계정은 질문 한도가 없습니다.")
    return user


async def reset_user(session: AsyncSession, *, actor: User, user_id: uuid.UUID) -> None:
    """Give one account its full questions back for the rest of today.

    계정 하나에 오늘 남은 시간 동안 질문 수를 다시 채워 준다.
    """
    user = await _target(session, user_id)
    user.quota_reset_at = datetime.now(UTC)
    await session.commit()
    log.info("quota_reset_user", user_id=str(user.id), actor_id=str(actor.id))


async def set_user_limit(
    session: AsyncSession,
    *,
    actor: User,
    user_id: uuid.UUID,
    unlimited: bool,
    daily_limit: int | None,
) -> None:
    """Set one account's no-limit switch and own number (None = role default).

    계정 하나의 무제한 스위치와 개인 숫자를 정한다 (None = 역할 기본).
    """
    user = await _target(session, user_id)
    user.quota_unlimited = unlimited
    user.daily_limit_override = daily_limit
    await session.commit()
    log.info(
        "quota_limit_changed",
        user_id=str(user.id),
        unlimited=unlimited,
        daily_limit=daily_limit,
        actor_id=str(actor.id),
    )
