"""Owner system tab routes.

owner 시스템 탭 라우트.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.config import settings
from api.app.core.deps import OwnerUser, SessionDep
from api.app.db.models import BackupRun
from api.app.schemas.admin_system import BackupRunOut, BackupStatusOut

router = APIRouter(prefix="/admin/system", tags=["admin"])


async def _latest(session: AsyncSession, kind: str, ok: bool | None = None) -> BackupRun | None:
    query = select(BackupRun).where(BackupRun.kind == kind)
    if ok is not None:
        query = query.where(BackupRun.ok == ok)
    query = query.order_by(BackupRun.finished_at.desc()).limit(1)
    return (await session.execute(query)).scalar_one_or_none()


def _aware(value: datetime) -> datetime:
    # SQLite (tests) drops the timezone; stored values are UTC.
    # SQLite(테스트)는 시간대를 버린다. 저장 값은 UTC다.
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def _out(run: BackupRun | None) -> BackupRunOut | None:
    if run is None:
        return None
    return BackupRunOut(
        kind=run.kind,
        ok=run.ok,
        backup_name=run.backup_name,
        note=run.note,
        finished_at=_aware(run.finished_at),
    )


@router.get("/backups")
async def backup_status(current: OwnerUser, session: SessionDep) -> BackupStatusOut:
    """Newest backup, failure and restore check, with stale flags.

    최신 백업·실패·복구 점검과 경고 여부.
    """
    now = datetime.now(UTC)
    backup = await _latest(session, "backup", ok=True)
    failure = await _latest(session, "backup", ok=False)
    check = await _latest(session, "restore_check")
    if (
        failure is not None
        and backup is not None
        and _aware(failure.finished_at) <= _aware(backup.finished_at)
    ):
        failure = None
    backup_limit = timedelta(hours=settings.backup_stale_hours)
    check_limit = timedelta(days=settings.backup_check_stale_days)
    return BackupStatusOut(
        last_backup=_out(backup),
        last_failure=_out(failure),
        last_check=_out(check),
        backup_stale=backup is None or now - _aware(backup.finished_at) > backup_limit,
        check_stale=check is None or not check.ok or now - _aware(check.finished_at) > check_limit,
        backup_stale_hours=settings.backup_stale_hours,
        check_stale_days=settings.backup_check_stale_days,
    )
