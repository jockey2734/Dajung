"""Version history for curated notes as files: snapshots plus an append-only log (ADR-036).

정리 노트의 판 기록을 파일로: 판 사본 + 추가만 하는 사건 기록 (ADR-036).

data/knowledge/.history/<folder>/<name>/ holds one full copy per version and log.jsonl,
one event per line. The state (versions, hidden flags, index status) is rebuilt by
replaying the log, so nothing is ever rewritten and a hidden version keeps its file.
data/knowledge/.history/<폴더>/<이름>/에 판마다 전체 사본과 log.jsonl(한 줄에 사건
하나)을 둔다. 상태(판·숨김·반영 상태)는 기록을 다시 읽어 만든다 — 아무것도 고쳐 쓰지
않고, 숨긴 판도 파일이 남는다.
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from api.app.notes.paths import history_dir, history_root

Kind = Literal["save", "create", "restore", "server_edit"]
IndexStatus = Literal["pending", "done", "failed"]
LOG_NAME = "log.jsonl"


@dataclass
class Version:
    id: str
    file: str
    saved_at: datetime
    kind: Kind
    hash: str
    by_id: str | None = None
    by_name: str | None = None
    restored_from: str | None = None
    hidden: bool = False
    index_status: IndexStatus | None = None


@dataclass
class History:
    versions: list[Version] = field(default_factory=list)

    def current(self) -> Version | None:
        return self.versions[-1] if self.versions else None

    def get(self, version_id: str) -> Version | None:
        return next((v for v in self.versions if v.id == version_id), None)


def content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


@contextmanager
def notes_lock() -> Iterator[None]:
    """One note write at a time, across threads and processes.

    노트 쓰기는 스레드·프로세스를 가리지 않고 한 번에 하나.
    Separate from the ingest lock (#144): a save finishes at once even while a long
    `make ingest` runs; only its re-index waits for that.
    인제스트 잠금(#144)과 따로: 긴 `make ingest` 중에도 저장은 바로 끝나고 재색인만 기다린다.
    """
    root = history_root()
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def _parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value)


def load_history(note: Path) -> History:
    """Replay the note's log into its versions, oldest first.

    노트의 기록을 다시 읽어 판 목록을 만든다 (오래된 것부터).
    """
    log = history_dir(note) / LOG_NAME
    history = History()
    if not log.exists():
        return history
    for line in log.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        event: dict[str, Any] = json.loads(line)
        kind = event.get("type")
        if kind == "version":
            history.versions.append(
                Version(
                    id=event["id"],
                    file=event["file"],
                    saved_at=_parse_time(event["saved_at"]),
                    kind=event["kind"],
                    hash=event["hash"],
                    by_id=event.get("by_id"),
                    by_name=event.get("by_name"),
                    restored_from=event.get("restored_from"),
                )
            )
            continue
        version = history.get(str(event.get("version")))
        if version is None:
            continue
        if kind == "hide":
            version.hidden = True
        elif kind == "unhide":
            version.hidden = False
        elif kind == "indexed":
            version.index_status = event["status"]
    return history


def append_event(note: Path, event: dict[str, Any]) -> None:
    folder = history_dir(note)
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / LOG_NAME).open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(event, ensure_ascii=False) + "\n")


def snapshot_text(note: Path, version: Version) -> str:
    return (history_dir(note) / version.file).read_text(encoding="utf-8")


def record_version(
    note: Path,
    content: str,
    *,
    kind: Kind,
    by: tuple[str, str | None] | None = None,
    restored_from: str | None = None,
    now: datetime | None = None,
) -> Version:
    """Write a full copy of `content` and log it as a new version.

    `content` 전체 사본을 쓰고 새 판으로 기록한다.
    """
    at = now or datetime.now(UTC)
    version_id = f"{at:%Y%m%dT%H%M%S}Z-{uuid.uuid4().hex[:4]}"
    version = Version(
        id=version_id,
        file=f"{version_id}.md",
        saved_at=at,
        kind=kind,
        hash=content_hash(content),
        by_id=by[0] if by else None,
        by_name=by[1] if by else None,
        restored_from=restored_from,
        index_status="pending" if kind != "server_edit" else None,
    )
    folder = history_dir(note)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / version.file).write_text(content, encoding="utf-8")
    event: dict[str, Any] = {
        "type": "version",
        "id": version.id,
        "file": version.file,
        "saved_at": at.isoformat(),
        "kind": kind,
        "hash": version.hash,
        "by_id": version.by_id,
        "by_name": version.by_name,
    }
    if restored_from:
        event["restored_from"] = restored_from
    append_event(note, event)
    if version.index_status == "pending":
        append_event(
            note,
            {"type": "indexed", "version": version.id, "status": "pending", "at": at.isoformat()},
        )
    return version
