"""Current-info versions: read, save with a conflict check, list, restore (ADR-035).

현재 정보 판: 읽기, 충돌 검사 저장, 목록, 되돌리기 (ADR-035).

The database holds every saved version; the Markdown file under data/knowledge/
is rewritten from the newest one on each save. Editor names stay in the
database. Logs carry ids and counts only — never titles or bodies.

DB가 저장된 모든 판을 갖고, data/knowledge/ 아래 Markdown 파일은 저장할 때마다
최신 판으로 다시 쓴다. 편집자 이름은 DB에만 있다. 로그에는 id와 개수만 — 제목·본문은
남기지 않는다.
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.clock import KST, semester_label
from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.db.models import InfoVersion, User
from api.app.info.render import Section, render_info
from api.app.ingest.metadata import CURRENT_INFO_FILENAME

log = get_logger(__name__)

INFO_FILENAME = CURRENT_INFO_FILENAME
MAX_SECTIONS = 20
MAX_TITLE_CHARS = 40
MAX_BODY_CHARS = 4000
# Shown before the first save (spec §5.1).
# 첫 저장 전에 보여 주는 제목 (스펙 §5.1).
DEFAULT_TITLES = ("회비", "쓰는 플랫폼", "집행부 결정")
CONFLICT_MESSAGE = "다른 집행부가 먼저 저장했습니다. 새로고침 후 다시 저장하세요."


class InfoConflictError(Exception):
    """Someone saved after the version this edit started from.

    이 편집이 시작한 판 뒤에 누군가 저장했다.
    """


class InfoInvalidError(ValueError):
    """A section breaks a limit; the message is shown to the editor.

    섹션이 한도를 어겼다. 메시지는 편집자에게 보인다.
    """


class InfoCurrentVersionError(Exception):
    """The current version cannot be deleted.

    지금 판은 지울 수 없다.
    """


class InfoNotFoundError(LookupError):
    """No version with that id.

    그 id의 판이 없다.
    """


@dataclass(frozen=True)
class SectionIn:
    title: str
    body: str


@dataclass(frozen=True)
class VersionView:
    version: InfoVersion
    saver: User | None


def info_path() -> Path:
    return settings.data_dir / "knowledge" / INFO_FILENAME


def clean_sections(sections: list[SectionIn]) -> list[SectionIn]:
    """Collapse title spaces, trim bodies and enforce the limits (spec §3.2).

    제목 공백을 하나로, 본문 앞뒤를 자르고 한도를 지킨다 (스펙 §3.2).
    """
    if len(sections) > MAX_SECTIONS:
        raise InfoInvalidError(f"섹션은 {MAX_SECTIONS}개까지 둘 수 있습니다.")
    seen: set[str] = set()
    cleaned: list[SectionIn] = []
    for section in sections:
        title = " ".join(section.title.split())
        body = section.body.replace("\r\n", "\n").strip()
        if not title:
            raise InfoInvalidError("섹션 제목을 적어 주세요.")
        if len(title) > MAX_TITLE_CHARS:
            raise InfoInvalidError(f"섹션 제목은 {MAX_TITLE_CHARS}자까지입니다.")
        if title in seen:
            raise InfoInvalidError(f"같은 섹션 제목이 두 번 있습니다: {title}")
        if len(body) > MAX_BODY_CHARS:
            raise InfoInvalidError(f"섹션 본문은 {MAX_BODY_CHARS:,}자까지입니다.")
        seen.add(title)
        cleaned.append(SectionIn(title=title, body=body))
    return cleaned


def stamp_sections(
    sections: list[SectionIn], previous: list[dict[str, Any]], today: str
) -> list[dict[str, Any]]:
    """Keep a section's change date when its body is the same as before, else today.

    본문이 직전 판과 같으면 바뀐 날짜를 이어받고, 아니면 오늘로 찍는다.
    """
    before = {str(item.get("title")): item for item in previous}
    stamped: list[dict[str, Any]] = []
    for section in sections:
        old = before.get(section.title)
        if old is not None and old.get("body") == section.body:
            changed_on = str(old.get("changed_on") or today)
        else:
            changed_on = today
        stamped.append({"title": section.title, "body": section.body, "changed_on": changed_on})
    return stamped


def write_info_file(sections: list[dict[str, Any]], now: datetime) -> Path:
    """Rewrite the generated file in one step: temp file, then rename.

    생성 파일을 한 번에 바꾼다: 임시 파일에 쓰고 이름을 바꾼다.
    """
    path = info_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    text = render_info(
        [
            Section(title=str(s["title"]), body=str(s["body"]), changed_on=str(s["changed_on"]))
            for s in sections
        ],
        semester=semester_label(now),
        today=now.astimezone(KST).date(),
    )
    # A dot name and .tmp suffix keep ingest away from the half-written file.
    # 점 이름과 .tmp 확장자로 ingest가 쓰다 만 파일을 건드리지 않게 한다.
    temp = path.with_name(f".{path.name}.tmp")
    temp.write_text(text, encoding="utf-8")
    os.replace(temp, path)
    return path


async def latest_version(session: AsyncSession) -> InfoVersion | None:
    result = await session.execute(select(InfoVersion).order_by(InfoVersion.seq.desc()).limit(1))
    return result.scalars().first()


async def _view(session: AsyncSession, version: InfoVersion) -> VersionView:
    saver = await session.get(User, version.created_by) if version.created_by else None
    return VersionView(version=version, saver=saver)


async def current_view(session: AsyncSession) -> VersionView | None:
    latest = await latest_version(session)
    return None if latest is None else await _view(session, latest)


async def get_version(session: AsyncSession, version_id: uuid.UUID) -> VersionView:
    version = await session.get(InfoVersion, version_id)
    if version is None:
        raise InfoNotFoundError(str(version_id))
    return await _view(session, version)


async def list_versions(session: AsyncSession, limit: int = 50) -> list[VersionView]:
    result = await session.execute(
        select(InfoVersion, User)
        .outerjoin(User, User.id == InfoVersion.created_by)
        .order_by(InfoVersion.seq.desc())
        .limit(limit)
    )
    return [VersionView(version=version, saver=saver) for version, saver in result.tuples()]


async def save_info(
    session: AsyncSession,
    *,
    actor: User,
    base_version_id: uuid.UUID | None,
    sections: list[SectionIn],
    restored_from: uuid.UUID | None = None,
    now: datetime | None = None,
) -> InfoVersion:
    """Add the next version, rewrite the file, and commit (spec §4.3).

    다음 판을 더하고 파일을 다시 쓴 뒤 커밋한다 (스펙 §4.3).
    Raises InfoConflictError when base_version_id is not the current version, or
    when another save took the same number first. A failed file write rolls the
    version back.
    base_version_id가 현재 판이 아니거나 다른 저장이 같은 번호를 먼저 가져가면
    InfoConflictError. 파일 쓰기가 실패하면 판도 되돌린다.
    """
    cleaned = clean_sections(sections)
    current = await latest_version(session)
    if (current.id if current else None) != base_version_id:
        raise InfoConflictError
    when = now or datetime.now(UTC)
    row = InfoVersion(
        seq=current.seq + 1 if current else 1,
        sections=stamp_sections(
            cleaned, current.sections if current else [], when.astimezone(KST).date().isoformat()
        ),
        created_by=actor.id,
        created_at=when,
        restored_from=restored_from,
        index_status="pending",
    )
    session.add(row)
    try:
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        raise InfoConflictError from exc
    try:
        write_info_file(row.sections, when)
    except OSError:
        await session.rollback()
        raise
    await session.commit()
    log.info(
        "info restored" if restored_from is not None else "info saved",
        actor_id=str(actor.id),
        version_id=str(row.id),
        seq=row.seq,
        sections=len(cleaned),
        chars=sum(len(s.body) for s in cleaned),
    )
    return row


async def restore_info(session: AsyncSession, *, actor: User, version_id: uuid.UUID) -> InfoVersion:
    """Save an old version's sections as the next version (spec §4.5).

    옛 판의 섹션을 다음 판으로 저장한다 (스펙 §4.5).
    """
    source = await session.get(InfoVersion, version_id)
    if source is None:
        raise InfoNotFoundError(str(version_id))
    current = await latest_version(session)
    return await save_info(
        session,
        actor=actor,
        base_version_id=current.id if current else None,
        sections=[SectionIn(title=str(s["title"]), body=str(s["body"])) for s in source.sections],
        restored_from=source.id,
    )


async def delete_version(session: AsyncSession, *, actor: User, version_id: uuid.UUID) -> None:
    """Erase one past version for good; the current one stays (운하 2026-12-23).

    지난 판 하나를 완전히 지운다. 지금 판은 남긴다 (운하 2026-12-23).
    The current version is what the file and the answers come from, and it holds the
    highest seq, so a deleted number is never given out again. A version restored from
    the deleted one keeps its text and only loses the link.
    지금 판은 파일과 답변의 바탕이고 가장 큰 seq를 가지므로, 지운 번호가 다시 쓰이지
    않는다. 지운 판에서 되돌린 판은 내용은 그대로 두고 연결만 잃는다.
    """
    version = await session.get(InfoVersion, version_id)
    if version is None:
        raise InfoNotFoundError(str(version_id))
    latest = await latest_version(session)
    if latest is not None and latest.id == version.id:
        raise InfoCurrentVersionError
    seq = version.seq
    await session.execute(
        update(InfoVersion)
        .where(InfoVersion.restored_from == version_id)
        .values(restored_from=None)
    )
    await session.delete(version)
    try:
        await session.commit()
    except IntegrityError as exc:
        # Someone restored this version at the same moment.
        # 같은 순간에 누군가 이 판으로 되돌렸다.
        await session.rollback()
        raise InfoConflictError from exc
    log.info("info version deleted", actor_id=str(actor.id), version_id=str(version_id), seq=seq)
