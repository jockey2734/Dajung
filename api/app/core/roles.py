"""Account roles and what each one may do (ADR-034).

계정 역할과 역할별로 할 수 있는 일 (ADR-034).
owner = system owner, president = 회장, staff = 집행부, member = 일반 부원.
owner = 시스템 운영자, president = 회장, staff = 집행부, member = 일반 부원.
"""

from __future__ import annotations

from api.app.core.config import settings

OWNER = "owner"
PRESIDENT = "president"
STAFF = "staff"
MEMBER = "member"
ROLES = (OWNER, PRESIDENT, STAFF, MEMBER)


def is_executive(role: str) -> bool:
    """집행부 accounts: club documents, the file list, uploads and the pantry.

    집행부 계정인가: 동아리 자료·파일 목록·업로드·팬트리를 쓸 수 있다.
    """
    return role in (OWNER, PRESIDENT, STAFF)


def daily_limit(role: str) -> int | None:
    """Questions per KST day; None = no cap (owner, president).

    KST 하루 질문 수. None = 한도 없음 (owner·회장).
    """
    if role in (OWNER, PRESIDENT):
        return None
    if role == MEMBER:
        return settings.member_daily_chat_limit
    return settings.daily_chat_limit


def has_term(role: str) -> bool:
    """Only staff terms end; owner, president and members have none (2026-12-10).

    임기가 끝나는 건 집행부뿐이다. owner·회장·일반 부원은 임기가 없다 (2026-12-10).
    """
    return role == STAFF
