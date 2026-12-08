"""Role changes outside president handover, each with an audit row (ADR-034).

회장 인계 밖의 역할 변경과 그 감사 행 (ADR-034).
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.account_term import is_account_expired
from api.app.core.logging import get_logger
from api.app.core.roles import MEMBER, STAFF
from api.app.db.models import RoleChange, User

log = get_logger(__name__)


async def demote_if_expired(
    session: AsyncSession, user: User, *, now: datetime | None = None
) -> bool:
    """Turn a staff account whose term ended into a normal member.

    임기가 끝난 집행부 계정을 일반 부원으로 바꾼다.
    The UPDATE is conditional on the stored role and term, so two requests at
    once leave exactly one audit row.
    UPDATE가 저장된 역할·임기를 조건으로 하므로 동시 요청 둘이 와도 감사 행은
    정확히 하나다.
    """
    current = now or datetime.now(UTC)
    if not is_account_expired(user.role, user.expires_at, now=current):
        return False
    result = await session.execute(
        update(User)
        .where(User.id == user.id, User.role == STAFF, User.expires_at < current)
        .values(role=MEMBER, expires_at=None)
        .execution_options(synchronize_session=False)
    )
    changed = int(getattr(result, "rowcount", 0) or 0) == 1
    if changed:
        session.add(
            RoleChange(
                user_id=user.id,
                from_role=STAFF,
                to_role=MEMBER,
                actor_id=None,
                reason="term_expired",
            )
        )
        log.info("term_expired_to_member", user_id=str(user.id))
    await session.commit()
    await session.refresh(user)
    return changed
