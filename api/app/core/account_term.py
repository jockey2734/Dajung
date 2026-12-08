"""Calendar-based account-term calculations.

달력 기준 계정 임기 계산.
"""

from __future__ import annotations

from calendar import monthrange
from datetime import UTC, datetime

from api.app.core.roles import has_term

ACCOUNT_TERM_MONTHS = 7
ACCOUNT_EXPIRED_MESSAGE = "계정 임기가 만료되었습니다. 회장에게 연장을 요청해 주세요."


def to_utc(moment: datetime) -> datetime:
    """Normalize SQLite-naive and PostgreSQL-aware datetimes to UTC.

    SQLite naive·PostgreSQL aware datetime을 UTC로 정규화한다.
    """
    if moment.tzinfo is None:
        return moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC)


def add_months(moment: datetime, months: int) -> datetime:
    """Add calendar months and clamp the day to the destination month end.

    달력 월을 더하고 날짜를 도착 월의 말일로 제한한다.
    """
    month_index = moment.year * 12 + (moment.month - 1) + months
    year, zero_based_month = divmod(month_index, 12)
    month = zero_based_month + 1
    day = min(moment.day, monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)


def is_account_expired(
    role: str,
    expires_at: datetime | None,
    *,
    now: datetime | None = None,
) -> bool:
    """Return whether a staff account has passed its stored term.

    집행부 계정이 저장된 임기를 지났는지 반환한다.
    Only staff terms end (ADR-034): owner and members have none, and the
    president's is ignored until handover.
    임기가 끝나는 건 집행부뿐이다 (ADR-034): owner·일반 부원은 임기가 없고,
    회장 임기는 인계 전까지 무시한다.
    """
    if not has_term(role) or expires_at is None:
        return False
    current = now or datetime.now(UTC)
    return to_utc(expires_at) < to_utc(current)
