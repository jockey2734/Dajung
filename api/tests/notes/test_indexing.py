from __future__ import annotations

from pathlib import Path

import pytest

from api.app.ingest.pipeline import IngestReport
from api.app.notes import indexing, service, store


def _saved(root: Path) -> tuple[Path, str]:
    path = root / "tea" / "녹차.md"
    note = service.read_note(path)
    v = service.save_note(
        path, user_id="u", user_name=None, base_hash=note.hash, body="새", semester=""
    )
    return path, v.id


def test_success_marks_the_version_done(notes_root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path, vid = _saved(notes_root)
    seen: list[Path] = []

    def fake(p: Path) -> IngestReport:
        seen.append(p)
        return IngestReport()

    monkeypatch.setattr(indexing, "run_ingest_file", fake)
    assert indexing.reindex_note(path, vid) == "done"
    assert seen == [path]
    assert store.load_history(path).get(vid).index_status == "done"  # type: ignore[union-attr]


def test_errors_and_exceptions_mark_it_failed(
    notes_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path, vid = _saved(notes_root)
    report = IngestReport()
    report.errors.append(("녹차.md", "boom"))
    monkeypatch.setattr(indexing, "run_ingest_file", lambda p: report)
    assert indexing.reindex_note(path, vid) == "failed"

    def boom(p: Path) -> IngestReport:
        raise RuntimeError("qdrant down")

    monkeypatch.setattr(indexing, "run_ingest_file", boom)
    assert indexing.reindex_note(path, vid) == "failed"
    assert store.load_history(path).get(vid).index_status == "failed"  # type: ignore[union-attr]
