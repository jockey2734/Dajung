"""Owner system tab API schemas.

owner 시스템 탭 API 스키마.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class BackupRunOut(BaseModel):
    kind: str
    ok: bool
    backup_name: str
    note: str | None
    finished_at: datetime


class BackupStatusOut(BaseModel):
    last_backup: BackupRunOut | None
    # Newest failed backup, only when it is newer than last_backup.
    # 가장 최근 실패한 백업. last_backup보다 새로울 때만 담는다.
    last_failure: BackupRunOut | None
    last_check: BackupRunOut | None
    backup_stale: bool
    check_stale: bool
    backup_stale_hours: int
    check_stale_days: int
