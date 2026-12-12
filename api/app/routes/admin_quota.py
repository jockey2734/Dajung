"""Admin quota-control routes (owner and president, 2026-12-08).

관리자 한도 조절 라우트 (owner·회장, 2026-12-08).

Every route answers with the whole overview so the admin table can redraw
from one response.

모든 라우트가 전체 현황으로 답해 관리자 표가 응답 하나로 다시 그려진다.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter

from api.app.core.deps import AdminUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.roles import ROLES, daily_limit
from api.app.quota_admin import (
    QuotaTargetError,
    QuotaTargetNotFoundError,
    quota_overview,
    reset_everyone,
    reset_user,
    set_limits_enabled,
    set_user_limit,
)
from api.app.schemas.admin_quota import (
    QuotaOverviewOut,
    QuotaSettingsUpdate,
    QuotaUserOut,
    QuotaUserUpdate,
)

router = APIRouter(prefix="/admin/quota", tags=["admin"])


async def _overview(session: SessionDep) -> QuotaOverviewOut:
    overview = await quota_overview(session)
    return QuotaOverviewOut(
        limits_enabled=overview.state.limits_enabled,
        reset_all_at=overview.state.reset_all_at,
        users=[
            QuotaUserOut(
                user_id=row.user.id,
                name=row.user.name,
                nickname=row.user.nickname,
                role=row.user.role,
                status=row.user.status,
                used_today=row.used,
                limit=row.limit,
                remaining=None if row.limit is None else max(0, row.limit - row.used),
                source=row.source,
                unlimited=row.user.quota_unlimited,
                daily_limit_override=row.user.daily_limit_override,
            )
            for row in overview.rows
        ],
        role_limits={role: daily_limit(role) for role in ROLES},
    )


def _translate(exc: Exception) -> ApiError:
    if isinstance(exc, QuotaTargetNotFoundError):
        return ApiError(404, "user_not_found", "계정을 찾을 수 없습니다.")
    return ApiError(422, "quota_invalid", str(exc))


@router.get("")
async def get_quota(current: AdminUser, session: SessionDep) -> QuotaOverviewOut:
    return await _overview(session)


@router.patch("/settings")
async def update_settings(
    body: QuotaSettingsUpdate, current: AdminUser, session: SessionDep
) -> QuotaOverviewOut:
    await set_limits_enabled(session, actor=current, enabled=body.limits_enabled)
    return await _overview(session)


@router.post("/reset")
async def reset_all(current: AdminUser, session: SessionDep) -> QuotaOverviewOut:
    await reset_everyone(session, actor=current)
    return await _overview(session)


@router.post("/users/{user_id}/reset")
async def reset_one(
    user_id: uuid.UUID, current: AdminUser, session: SessionDep
) -> QuotaOverviewOut:
    try:
        await reset_user(session, actor=current, user_id=user_id)
    except (QuotaTargetNotFoundError, QuotaTargetError) as exc:
        raise _translate(exc) from exc
    return await _overview(session)


@router.patch("/users/{user_id}")
async def update_user_limit(
    user_id: uuid.UUID, body: QuotaUserUpdate, current: AdminUser, session: SessionDep
) -> QuotaOverviewOut:
    try:
        await set_user_limit(
            session,
            actor=current,
            user_id=user_id,
            unlimited=body.unlimited,
            daily_limit=body.daily_limit,
        )
    except (QuotaTargetNotFoundError, QuotaTargetError) as exc:
        raise _translate(exc) from exc
    return await _overview(session)
