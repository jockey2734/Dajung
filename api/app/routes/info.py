"""Current-info page routes: every 집행부 account edits, owner/president restore
and delete past versions (ADR-035).

현재 정보 페이지 라우트: 집행부 누구나 고치고, owner·회장이 되돌리고 지난 판을
지운다 (ADR-035).
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any, cast

from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.deps import AdminUser, SessionDep, StaffUser
from api.app.core.errors import ApiError
from api.app.core.roles import OWNER, PRESIDENT
from api.app.db.base import get_session_factory
from api.app.db.models import User
from api.app.info.indexing import reindex_info
from api.app.info.service import (
    CONFLICT_MESSAGE,
    DEFAULT_TITLES,
    InfoConflictError,
    InfoCurrentVersionError,
    InfoInvalidError,
    InfoNotFoundError,
    SectionIn,
    VersionView,
    current_view,
    delete_version,
    get_version,
    list_versions,
    restore_info,
    save_info,
)
from api.app.schemas.info import (
    IndexStatus,
    InfoOut,
    InfoSectionOut,
    InfoUpdate,
    InfoVersionOut,
    InfoVersionSummary,
)

router = APIRouter(prefix="/info", tags=["info"])

FactoryDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)]


def _name(user: User | None) -> str | None:
    return None if user is None else (user.nickname or user.name)


def _sections(items: list[dict[str, Any]]) -> list[InfoSectionOut]:
    return [
        InfoSectionOut(
            title=str(item["title"]),
            body=str(item["body"]),
            changed_on=item.get("changed_on"),
        )
        for item in items
    ]


def _out(view: VersionView | None, viewer: User) -> InfoOut:
    can_restore = viewer.role in (OWNER, PRESIDENT)
    if view is None:
        return InfoOut(
            version_id=None,
            seq=None,
            sections=[InfoSectionOut(title=t, body="", changed_on=None) for t in DEFAULT_TITLES],
            saved_at=None,
            saved_by_name=None,
            index_status=None,
            can_restore=can_restore,
        )
    version = view.version
    return InfoOut(
        version_id=version.id,
        seq=version.seq,
        sections=_sections(version.sections),
        saved_at=version.created_at,
        saved_by_name=_name(view.saver),
        index_status=cast(IndexStatus, version.index_status),
        can_restore=can_restore,
    )


@router.get("")
async def get_info(current: StaffUser, session: SessionDep) -> InfoOut:
    return _out(await current_view(session), current)


@router.put("")
async def put_info(
    body: InfoUpdate,
    background_tasks: BackgroundTasks,
    current: StaffUser,
    session: SessionDep,
    factory: FactoryDep,
) -> InfoOut:
    try:
        row = await save_info(
            session,
            actor=current,
            base_version_id=body.base_version_id,
            sections=[SectionIn(title=s.title, body=s.body) for s in body.sections],
        )
    except InfoConflictError as exc:
        raise ApiError(409, "info_conflict", CONFLICT_MESSAGE) from exc
    except InfoInvalidError as exc:
        raise ApiError(422, "info_invalid", str(exc)) from exc
    background_tasks.add_task(reindex_info, row.id, factory)
    return _out(VersionView(version=row, saver=current), current)


@router.get("/versions")
async def get_versions(current: StaffUser, session: SessionDep) -> list[InfoVersionSummary]:
    return [
        InfoVersionSummary(
            version_id=view.version.id,
            seq=view.version.seq,
            saved_at=view.version.created_at,
            saved_by_name=_name(view.saver),
            titles=[str(item["title"]) for item in view.version.sections],
            restored_from=view.version.restored_from,
        )
        for view in await list_versions(session)
    ]


@router.get("/versions/{version_id}")
async def get_one_version(
    version_id: uuid.UUID, current: StaffUser, session: SessionDep
) -> InfoVersionOut:
    try:
        view = await get_version(session, version_id)
    except InfoNotFoundError as exc:
        raise ApiError(404, "info_not_found", "그 판을 찾을 수 없습니다.") from exc
    return InfoVersionOut(
        version_id=view.version.id,
        seq=view.version.seq,
        saved_at=view.version.created_at,
        saved_by_name=_name(view.saver),
        sections=_sections(view.version.sections),
        restored_from=view.version.restored_from,
    )


@router.post("/versions/{version_id}/restore")
async def restore_version(
    version_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    current: AdminUser,
    session: SessionDep,
    factory: FactoryDep,
) -> InfoOut:
    try:
        row = await restore_info(session, actor=current, version_id=version_id)
    except InfoNotFoundError as exc:
        raise ApiError(404, "info_not_found", "그 판을 찾을 수 없습니다.") from exc
    except InfoConflictError as exc:
        raise ApiError(409, "info_conflict", CONFLICT_MESSAGE) from exc
    background_tasks.add_task(reindex_info, row.id, factory)
    return _out(VersionView(version=row, saver=current), current)


@router.delete("/versions/{version_id}", status_code=204)
async def delete_one_version(
    version_id: uuid.UUID, current: AdminUser, session: SessionDep
) -> None:
    try:
        await delete_version(session, actor=current, version_id=version_id)
    except InfoNotFoundError as exc:
        raise ApiError(404, "info_not_found", "그 판을 찾을 수 없습니다.") from exc
    except InfoCurrentVersionError as exc:
        raise ApiError(409, "info_current_version", "지금 판은 지울 수 없습니다.") from exc
    except InfoConflictError as exc:
        raise ApiError(
            409,
            "info_conflict",
            "방금 이 판으로 되돌린 사람이 있습니다. 새로고침 후 다시 해 주세요.",
        ) from exc
