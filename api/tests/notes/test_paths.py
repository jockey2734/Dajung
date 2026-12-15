from __future__ import annotations

from pathlib import Path

import pytest

from api.app.notes import paths


def test_lists_notes_but_not_current_info_or_history(notes_root: Path) -> None:
    (notes_root / ".history" / "tea" / "녹차").mkdir(parents=True)
    (notes_root / ".history" / "tea" / "녹차" / "v1.md").write_text("old", encoding="utf-8")
    names = [p.name for p in paths.list_notes()]
    assert names == ["인계.md", "비밀.md", "녹차.md"]


def test_finds_a_note_by_its_doc_id(notes_root: Path) -> None:
    note = notes_root / "tea" / "녹차.md"
    assert paths.find_note(paths.note_id(note)) == note
    assert paths.find_note("nope") is None


def test_history_dir_mirrors_the_note_path(notes_root: Path) -> None:
    assert (
        paths.history_dir(notes_root / "tea" / "녹차.md")
        == notes_root / ".history" / "tea" / "녹차"
    )


def test_folders_skip_dot_folders(notes_root: Path) -> None:
    (notes_root / ".history").mkdir()
    assert paths.note_folders() == ["handover", "rules", "tea"]


def test_new_note_names_are_checked(notes_root: Path) -> None:
    assert paths.new_note_path("tea", "백차 가이드") == notes_root / "tea" / "백차_가이드.md"
    assert paths.new_note_path("tea", "백차.md") == notes_root / "tea" / "백차.md"
    for folder, name in [
        ("nope", "a"),
        ("tea", " "),
        ("tea", "../a"),
        ("tea", ".a"),
        ("tea", "a/b"),
        ("tea", "가" * 41),
    ]:
        with pytest.raises(paths.NoteNameError):
            paths.new_note_path(folder, name)
    with pytest.raises(paths.NoteNameError):
        paths.new_note_path("tea", "현재_정보")


def test_restricted_means_restricted_or_high_sensitivity() -> None:
    assert paths.is_restricted({"restricted": True})
    assert paths.is_restricted({"sensitivity": "high"})
    assert not paths.is_restricted({"sensitivity": "low"})


def test_history_copies_and_temp_files_are_never_ingested(notes_root: Path) -> None:
    # Old versions must never show up in answers (ADR-036).
    # 옛 판은 답변에 절대 나오지 않아야 한다 (ADR-036).
    from api.app.core.config import settings
    from api.app.ingest.exclude import is_excluded

    snapshot = notes_root / ".history" / "tea" / "녹차" / "20261209T000000Z-ab12.md"
    temp = notes_root / "tea" / ".녹차.md.tmp"
    assert is_excluded(snapshot, root=settings.data_dir)[0]
    assert is_excluded(temp, root=settings.data_dir)[0]
    assert not is_excluded(notes_root / "tea" / "녹차.md", root=settings.data_dir)[0]


def test_research_folders_are_locked() -> None:
    # Tea, coffee and equipment notes are the owner's research (ADR-036 amendment).
    # 차·커피·다구 노트는 owner의 연구 노트다 (ADR-036 개정).
    for folder in ("tea", "coffee", "equipment", "tea/sub"):
        assert paths.is_locked_folder(folder)
    for folder in ("handover", "rules", "checklists", "history", "budget", "teaware"):
        assert not paths.is_locked_folder(folder)
