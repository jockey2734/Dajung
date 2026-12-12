"""Invitation administration routes backed by the CLI service.

CLI 서비스로 동작하는 통과번호 관리 라우트.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter

from api.app.core.deps import AdminUser, SessionDep
from api.app.core.errors import ApiError
from api.app.invitations import (
    InvitationDaysError,
    InvitationPrefixNotFoundError,
    InvitationSummary,
    SignupName,
    create_invitation,
    list_invitations,
    revoke_invitation,
    signup_names,
)
from api.app.schemas.admin_invitations import (
    InvitationCreatedOut,
    InvitationCreateRequest,
    InvitationOut,
    InvitationSignupOut,
)

router = APIRouter(prefix="/admin/invitations", tags=["admin"])


def _invitation_out(row: InvitationSummary, names: list[SignupName]) -> InvitationOut:
    return InvitationOut(
        id=row.id,
        role=row.role,
        note=row.note,
        expires_at=row.expires_at,
        status=row.status,
        used_at=row.used_at,
        signups=row.signups,
        signup_names=[InvitationSignupOut(name=n.name, nickname=n.nickname) for n in names],
    )


@router.get("")
async def get_invitations(current: AdminUser, session: SessionDep) -> list[InvitationOut]:
    rows = await list_invitations(session)
    names = await signup_names(session)
    return [_invitation_out(row, names.get(row.id, [])) for row in rows]


@router.post("", status_code=201)
async def issue_invitation(
    body: InvitationCreateRequest,
    current: AdminUser,
    session: SessionDep,
) -> InvitationCreatedOut:
    try:
        created = await create_invitation(session, role=body.role, note=body.note, days=body.days)
    except InvitationDaysError as exc:
        raise ApiError(422, "invalid_days", str(exc)) from exc
    return InvitationCreatedOut(
        id=created.id,
        code=created.code,
        role=created.role,
        note=created.note,
        expires_at=created.expires_at,
    )


@router.post("/{invitation_id}/revoke")
async def revoke_invitation_code(
    invitation_id: uuid.UUID,
    current: AdminUser,
    session: SessionDep,
) -> InvitationOut:
    try:
        revoked = await revoke_invitation(session, str(invitation_id))
    except InvitationPrefixNotFoundError as exc:
        raise ApiError(404, "invitation_not_found", "통과번호를 찾을 수 없습니다.") from exc
    names = await signup_names(session)
    return _invitation_out(revoked, names.get(revoked.id, []))
