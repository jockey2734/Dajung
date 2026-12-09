from __future__ import annotations

import json
from pathlib import Path

from api.app.notes import store
from api.app.notes.paths import history_dir


def test_a_version_is_a_full_copy_plus_a_log_line(notes_root: Path) -> None:
    note = notes_root / "tea" / "녹차.md"
    v = store.record_version(note, "본문 1", kind="save", by=("u1", "총무"))
    folder = history_dir(note)
    assert (folder / v.file).read_text(encoding="utf-8") == "본문 1"
    first = json.loads((folder / "log.jsonl").read_text(encoding="utf-8").splitlines()[0])
    assert first["type"] == "version" and first["by_name"] == "총무"
    history = store.load_history(note)
    assert [x.id for x in history.versions] == [v.id]
    assert history.current() == history.get(v.id)
    assert history.versions[0].index_status == "pending"
    assert store.snapshot_text(note, history.versions[0]) == "본문 1"


def test_replay_applies_hide_unhide_and_index_events(notes_root: Path) -> None:
    note = notes_root / "tea" / "녹차.md"
    a = store.record_version(note, "a", kind="server_edit")
    b = store.record_version(note, "b", kind="save", by=("u1", None))
    store.append_event(note, {"type": "hide", "version": a.id})
    store.append_event(note, {"type": "indexed", "version": b.id, "status": "done"})
    history = store.load_history(note)
    assert history.get(a.id).hidden  # type: ignore[union-attr]
    assert history.get(a.id).index_status is None  # type: ignore[union-attr]
    assert history.get(b.id).index_status == "done"  # type: ignore[union-attr]
    store.append_event(note, {"type": "unhide", "version": a.id})
    assert not store.load_history(note).get(a.id).hidden  # type: ignore[union-attr]


def test_no_log_means_no_versions(notes_root: Path) -> None:
    assert store.load_history(notes_root / "tea" / "녹차.md").versions == []


def test_hash_is_stable() -> None:
    assert store.content_hash("가") == store.content_hash("가") != store.content_hash("나")
