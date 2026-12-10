"""Account administration operations shared by admin routes.

관리자 라우트가 사용하는 계정 관리 작업.
"""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.account_term import to_utc
from api.app.core.roles import MEMBER, OWNER, PRESIDENT
from api.app.core.security import hash_password
from api.app.db.models import User


class AdminAccountNotFoundError(Exception):
    """Raised when the requested account does not exist.

    요청한 계정이 없을 때 발생한다.
    """


class AdminAccountPermissionError(Exception):
    """Raised when the actor cannot mutate the target account.

    실행자가 대상 계정을 수정할 수 없을 때 발생한다.
    """


class AdminAccountValidationError(Exception):
    """Raised when an account mutation violates an invariant.

    계정 변경이 불변 조건을 위반할 때 발생한다.
    """


@dataclass(frozen=True)
class AccountChanges:
    name: str | None = None
    name_supplied: bool = False
    expires_at: datetime | None = None
    expires_at_supplied: bool = False
    status: str | None = None
    status_supplied: bool = False
    title: str | None = None
    title_supplied: bool = False
    can_edit_pantry: bool | None = None
    can_edit_pantry_supplied: bool = False


async def list_admin_users(session: AsyncSession) -> list[User]:
    """Return all accounts in stable creation order.

    모든 계정을 생성 순서가 안정적으로 유지되도록 반환한다.
    """
    return list(
        (
            await session.execute(select(User).order_by(User.created_at.asc(), User.id.asc()))
        ).scalars()
    )


async def _target_user(session: AsyncSession, user_id: uuid.UUID) -> User:
    target = await session.get(User, user_id)
    if target is None:
        raise AdminAccountNotFoundError(user_id)
    return target


def _ensure_target_allowed(actor: User, target: User) -> None:
    if target.role == "owner" and (actor.role != "owner" or actor.id != target.id):
        raise AdminAccountPermissionError(target.id)


def _check_term(target: User, expires_at: datetime | None) -> None:
    """Allow an end date on staff only, and only one still ahead.

    임기 만료일은 집행부에만, 그리고 아직 오지 않은 날짜만 허용한다.
    Owner and president never end and members have no term (ADR-034, 2026-12-10).
    owner·회장은 끝나지 않고 일반 부원은 임기가 없다 (ADR-034, 2026-12-10).
    """
    if target.role in (OWNER, PRESIDENT):
        if expires_at is not None:
            raise AdminAccountValidationError("owner와 회장은 임기 만료일이 없습니다.")
        return
    if target.role == MEMBER:
        if expires_at is not None:
            raise AdminAccountValidationError(
                "일반 부원은 임기가 없습니다. 먼저 집행부로 지정하세요."
            )
        return
    if expires_at is None:
        raise AdminAccountValidationError("집행부 임기는 비워둘 수 없습니다.")
    # A past date would demote at once; "일반 부원으로" is the way to end a term now.
    # 지난 날짜는 바로 강등시킨다. 임기를 지금 끝내려면 "일반 부원으로"를 쓴다.
    if to_utc(expires_at) <= datetime.now(UTC):
        raise AdminAccountValidationError("임기 만료일은 지금보다 뒤여야 합니다.")


async def update_admin_user(
    session: AsyncSession,
    *,
    actor: User,
    user_id: uuid.UUID,
    changes: AccountChanges,
) -> User:
    """Apply validated account fields and commit once.

    검증한 계정 필드를 적용하고 한 번만 커밋한다.
    """
    target = await _target_user(session, user_id)
    _ensure_target_allowed(actor, target)
    if changes.status_supplied and changes.status == "suspended" and target.id == actor.id:
        raise AdminAccountValidationError("자기 자신을 정지할 수 없습니다.")
    if changes.expires_at_supplied:
        _check_term(target, changes.expires_at)
    # Executives already edit the pantry; the switch exists only for members (ADR-034).
    # 집행부는 이미 재고를 편집한다. 이 스위치는 일반 부원 전용 (ADR-034).
    if changes.can_edit_pantry_supplied and target.role != "member":
        raise AdminAccountValidationError("재고 편집 권한은 일반 부원에게만 줄 수 있습니다.")

    name = (changes.name or "").strip()
    if changes.name_supplied and not name:
        raise AdminAccountValidationError("실명은 비워 둘 수 없습니다.")

    if changes.name_supplied:
        target.name = name
    if changes.expires_at_supplied:
        target.expires_at = changes.expires_at
    if changes.status_supplied:
        assert changes.status is not None
        target.status = changes.status
    if changes.title_supplied:
        target.title = changes.title
    if changes.can_edit_pantry_supplied:
        target.can_edit_pantry = bool(changes.can_edit_pantry)
    await session.commit()
    return target


async def reset_admin_password(
    session: AsyncSession,
    *,
    actor: User,
    user_id: uuid.UUID,
) -> tuple[User, str]:
    """Replace one password and return its plaintext exactly once.

    비밀번호를 교체하고 평문을 정확히 한 번 반환한다.
    """
    target = await _target_user(session, user_id)
    _ensure_target_allowed(actor, target)
    temporary_password = secrets.token_urlsafe(12)
    target.password_hash = hash_password(temporary_password)
    target.must_change_password = True
    await session.commit()
    return target, temporary_password
