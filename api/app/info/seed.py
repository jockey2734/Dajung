"""First current-info version from the curated fee file (`dajung info init`, ADR-035).

큐레이션 회비 파일로 첫 현재 정보 판을 만든다 (`dajung info init`, ADR-035).
"""

from __future__ import annotations

from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.config import settings
from api.app.core.roles import OWNER
from api.app.db.models import InfoVersion, User
from api.app.documents import delete_document
from api.app.info.render import demote_headings
from api.app.info.service import SectionIn, latest_version, save_info
from api.app.ingest.metadata import doc_id_for, parse_frontmatter
from api.app.ingest.pipeline import load_manifest


class InfoAlreadyStartedError(Exception):
    """A version exists already; init is for the very first one.

    판이 이미 있다. init은 맨 처음 한 번용이다.
    """


class InfoOwnerMissingError(LookupError):
    """No owner account to record as the first editor.

    첫 편집자로 남길 owner 계정이 없다.
    """


def fee_body(text: str) -> str:
    """The fee file without frontmatter and its own h1, headings one level down.

    frontmatter와 파일 자신의 h1을 뺀 회비 파일 본문. 제목은 한 단계 아래로.
    """
    _, body = parse_frontmatter(text)
    lines = body.strip().splitlines()
    if lines and lines[0].startswith("# "):
        lines = lines[1:]
    return demote_headings("\n".join(lines).strip())


async def seed_from_fee(session: AsyncSession, source: Path) -> InfoVersion:
    if await latest_version(session) is not None:
        raise InfoAlreadyStartedError
    owner = (await session.execute(select(User).where(User.role == OWNER))).scalars().first()
    if owner is None:
        raise InfoOwnerMissingError
    sections = [
        SectionIn("회비", fee_body(source.read_text(encoding="utf-8"))),
        SectionIn("쓰는 플랫폼", ""),
        SectionIn("집행부 결정", ""),
    ]
    return await save_info(session, actor=owner, base_version_id=None, sections=sections)


def _manifest_key(source: Path) -> str | None:
    # Ingest keys the manifest by the path as it was given (live: relative
    # "data/knowledge/..."), so match on the resolved file, not the spelling.
    # ingest는 받은 경로 그대로 키를 쓴다(라이브: 상대 "data/knowledge/..."). 철자가
    # 아니라 실제 파일로 맞춘다.
    target = source.resolve()
    return next((key for key in load_manifest() if Path(key).resolve() == target), None)


def retire_fee_file(source: Path) -> str:
    """Move the old fee file to .trash and out of the index; say which happened.

    옛 회비 파일을 .trash로 옮기고 색인에서 뺀다. 무엇을 했는지 돌려준다.
    """
    key = _manifest_key(source)
    if key is not None:
        delete_document(doc_id_for(key))
        return "removed from index and moved"
    # Never indexed: only the file moves.
    # 색인된 적 없음: 파일만 옮긴다.
    trash = settings.data_dir / ".trash"
    trash.mkdir(parents=True, exist_ok=True)
    source.replace(trash / f"info-init-{source.name}")
    return "moved"
