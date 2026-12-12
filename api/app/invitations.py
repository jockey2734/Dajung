"""Invitation-code lifecycle shared by the admin API and the owner CLI.

관리자 API와 owner CLI가 함께 쓰는 통과번호 생명주기 작업.
Codes are per role and reusable until they expire (ADR-034).
코드는 역할별이고 만료 전까지 재사용된다 (ADR-034).
"""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.security import hash_invitation_code
from api.app.db.models import InvitationCode, User

InvitationStatus = Literal["활성", "만료", "사용됨"]

# Allowed validity per role in days (운하 2026-12-08): 집행부 1–14, 일반 부원 1–30.
# 역할별 유효 일수 (운하 2026-12-08): 집행부 1–14일, 일반 부원 1–30일.
DAY_RANGE: dict[str, tuple[int, int]] = {"staff": (1, 14), "member": (1, 30)}
ROLE_NAMES = {"staff": "집행부", "member": "일반 부원"}


class InvitationDaysError(ValueError):
    """Raised for an unknown role or days outside the role's range.

    알 수 없는 역할이거나 일수가 역할 범위를 벗어날 때 발생한다.
    """


def check_days(role: str, days: int) -> None:
    """Refuse an unknown role or a validity outside its range.

    알 수 없는 역할이나 범위 밖 유효 기간을 거절한다.
    """
    if role not in DAY_RANGE:
        raise InvitationDaysError("역할은 staff(집행부) 또는 member(일반 부원)입니다.")
    low, high = DAY_RANGE[role]
    if not low <= days <= high:
        raise InvitationDaysError(f"{ROLE_NAMES[role]} 통과번호는 {low}–{high}일만 가능합니다.")


@dataclass(frozen=True)
class CreatedInvitation:
    """One newly issued code whose plaintext exists only in memory.

    평문이 메모리에만 존재하는 신규 발급 코드.
    """

    id: uuid.UUID
    code: str
    role: str
    note: str | None
    expires_at: datetime


@dataclass(frozen=True)
class InvitationSummary:
    """Safe invitation metadata that never contains plaintext.

    평문을 포함하지 않는 안전한 통과번호 메타데이터.
    """

    id: uuid.UUID
    role: str
    note: str | None
    expires_at: datetime
    status: InvitationStatus
    used_at: datetime | None
    # Accounts that signed up with this code.
    # 이 코드로 가입한 계정 수.
    signups: int


class InvitationPrefixNotFoundError(Exception):
    """Raised when no invitation ID starts with the supplied prefix.

    입력 prefix로 시작하는 통과번호 ID가 없을 때 발생한다.
    """


class InvitationPrefixAmbiguousError(Exception):
    """Raised when an invitation ID prefix matches multiple rows.

    통과번호 ID prefix가 여러 행과 일치할 때 발생한다.
    """


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _status(row: InvitationCode, now: datetime) -> InvitationStatus:
    if row.used_at is not None:
        return "사용됨"
    if _as_utc(row.expires_at) <= now:
        return "만료"
    return "활성"


def _summary(row: InvitationCode, now: datetime, signups: int) -> InvitationSummary:
    return InvitationSummary(
        id=row.id,
        role=row.role,
        note=row.note,
        expires_at=_as_utc(row.expires_at),
        status=_status(row, now),
        used_at=_as_utc(row.used_at) if row.used_at is not None else None,
        signups=signups,
    )


async def _signup_counts(session: AsyncSession) -> dict[uuid.UUID, int]:
    rows = await session.execute(
        select(User.invitation_id, func.count())
        .where(User.invitation_id.is_not(None))
        .group_by(User.invitation_id)
    )
    return {
        invitation_id: int(count)
        for invitation_id, count in rows.tuples()
        if invitation_id is not None
    }


async def create_invitation(
    session: AsyncSession, *, role: str, note: str | None, days: int
) -> CreatedInvitation:
    """Create a reusable code for one role and persist only its SHA-256 digest.

    한 역할의 재사용 코드를 만들고 SHA-256 해시만 저장한다.
    """
    check_days(role, days)
    code = secrets.token_urlsafe(9)
    expires_at = datetime.now(UTC) + timedelta(days=days)
    row = InvitationCode(
        code_hash=hash_invitation_code(code),
        role=role,
        note=note,
        expires_at=expires_at,
    )
    session.add(row)
    await session.commit()
    return CreatedInvitation(
        id=row.id,
        code=code,
        role=role,
        note=row.note,
        expires_at=expires_at,
    )


@dataclass(frozen=True)
class SignupName:
    """An account that signed up with a code, as the admin console names it.

    통과번호로 가입한 계정, 관리 화면이 부르는 이름으로.
    """

    name: str
    nickname: str | None


async def signup_names(session: AsyncSession) -> dict[uuid.UUID, list[SignupName]]:
    """Who signed up with each code, oldest first; deleted accounts are left out.

    Reusable codes link accounts through users.invitation_id (ADR-034); the
    single-use codes from before it point at their one account through used_by.
    Owner and president already see every account, so this shows them nothing new.

    통과번호마다 가입한 계정, 먼저 가입한 순. 삭제된 계정은 뺀다. 재사용 코드는
    users.invitation_id로 이어지고 (ADR-034), 그 이전 일회용 코드는 used_by로 한
    계정을 가리킨다. 운영자·회장은 이미 모든 계정을 보므로 새로 드러나는 것은 없다.
    """
    names: dict[uuid.UUID, list[SignupName]] = {}
    linked = await session.execute(
        select(User.invitation_id, User.name, User.nickname)
        .where(User.invitation_id.is_not(None), User.status != "deleted")
        .order_by(User.created_at, User.id)
    )
    for invitation_id, name, nickname in linked.all():
        names.setdefault(invitation_id, []).append(SignupName(name, nickname))
    single = await session.execute(
        select(InvitationCode.id, User.name, User.nickname, User.invitation_id)
        .join(User, User.id == InvitationCode.used_by)
        .where(User.status != "deleted")
    )
    for code_id, name, nickname, invitation_id in single.all():
        # Already listed when the account also carries this code's id.
        # 그 계정이 이 코드 id도 가지고 있으면 이미 들어 있다.
        if invitation_id != code_id:
            names.setdefault(code_id, []).append(SignupName(name, nickname))
    return names


async def list_invitations(session: AsyncSession) -> list[InvitationSummary]:
    """Return newest-first invitation metadata with derived status.

    통과번호 메타데이터를 최신순 상태와 함께 반환한다.
    """
    rows = (
        (
            await session.execute(
                select(InvitationCode).order_by(
                    InvitationCode.created_at.desc(), InvitationCode.id.desc()
                )
            )
        )
        .scalars()
        .all()
    )
    now = datetime.now(UTC)
    counts = await _signup_counts(session)
    return [_summary(row, now, counts.get(row.id, 0)) for row in rows]


async def revoke_invitation(session: AsyncSession, prefix: str) -> InvitationSummary:
    """Expire the one invitation matching an ID prefix without deleting it.

    ID prefix와 일치하는 통과번호 하나를 삭제하지 않고 즉시 만료한다.
    """
    rows = (await session.execute(select(InvitationCode))).scalars().all()
    normalized = prefix.strip().lower()
    matches = [row for row in rows if str(row.id).lower().startswith(normalized)]
    if not matches:
        raise InvitationPrefixNotFoundError(prefix)
    if len(matches) > 1:
        raise InvitationPrefixAmbiguousError(prefix)

    row = matches[0]
    now = datetime.now(UTC)
    row.expires_at = now
    await session.commit()
    return _summary(row, now, (await _signup_counts(session)).get(row.id, 0))
