"""Role changes outside president handover, each with an audit row (ADR-034).

회장 인계 밖의 역할 변경과 그 감사 행 (ADR-034).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.account_term import ACCOUNT_TERM_MONTHS, add_months, is_account_expired, to_utc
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


class RoleChangeError(Exception):
    """A refused role change, with its API error code.

    거절된 역할 변경과 그 API 오류 코드.
    """

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class RoleChangeTargetNotFoundError(Exception):
    """Raised when the account to change does not exist.

    바꿀 계정이 없을 때 발생한다.
    """


async def change_role(
    session: AsyncSession,
    *,
    actor: User,
    user_id: uuid.UUID,
    role: str,
    expires_at: datetime | None,
    now: datetime | None = None,
) -> User:
    """Promote a member to staff or demote staff to member, with an audit row.

    일반 부원을 집행부로 올리거나 집행부를 일반 부원으로 내리고 감사 행을 남긴다.
    Promotion takes `expires_at` or a fresh 7-month term; demotion clears the term.
    승격은 `expires_at` 또는 새 7개월 임기, 강등은 임기를 비운다.
    """
    target = await session.get(User, user_id)
    if target is None:
        raise RoleChangeTargetNotFoundError(user_id)
    if target.role not in (STAFF, MEMBER) or role not in (STAFF, MEMBER) or target.role == role:
        raise RoleChangeError(
            "invalid_role_change", "집행부와 일반 부원 사이에서만 다른 역할로 바꿀 수 있습니다."
        )
    current = now or datetime.now(UTC)
    term: datetime | None
    if role == STAFF:
        term = expires_at or add_months(current, ACCOUNT_TERM_MONTHS)
        if to_utc(term) <= current:
            raise RoleChangeError("invalid_term", "임기 끝은 지금보다 뒤여야 합니다.")
        reason = "promoted"
    else:
        term = None
        reason = "demoted"
    session.add(
        RoleChange(
            user_id=target.id,
            from_role=target.role,
            to_role=role,
            actor_id=actor.id,
            reason=reason,
        )
    )
    target.role = role
    target.expires_at = term
    # A role change drops the member-only pantry grant; it is re-given by hand (ADR-034).
    # 역할이 바뀌면 일반 부원 전용 재고 권한을 지운다. 필요하면 다시 준다 (ADR-034).
    target.can_edit_pantry = False
    await session.commit()
    log.info("role_changed", user_id=str(target.id), to_role=role, actor_id=str(actor.id))
    return target
