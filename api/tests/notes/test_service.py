from __future__ import annotations

from pathlib import Path

import pytest

from api.app.notes import service, store
from api.app.notes.paths import history_dir


def _note(root: Path) -> Path:
    return root / "tea" / "녹차.md"


def _save(path: Path, body: str, semester: str = "") -> store.Version:
    note = service.read_note(path)
    return service.save_note(
        path, user_id="u1", user_name="총무", base_hash=note.hash, body=body, semester=semester
    )


def test_read_splits_frontmatter_and_body(notes_root: Path) -> None:
    note = service.read_note(_note(notes_root))
    assert note.frontmatter["doc_type"] == "tea_knowledge"
    assert note.body.startswith("# 녹차")
    assert note.folder == "tea"
    assert not note.restricted
    assert note.saved is None


def test_first_save_keeps_the_server_original_then_the_new_version(notes_root: Path) -> None:
    path = _note(notes_root)
    original = path.read_text(encoding="utf-8")
    v = _save(path, "# 녹차\n75도.", semester="2026-1")
    text = path.read_text(encoding="utf-8")
    assert "75도." in text and "semester: 2026-1" in text and "doc_type: tea_knowledge" in text
    history = store.load_history(path)
    assert [x.kind for x in history.versions] == ["server_edit", "save"]
    assert store.snapshot_text(path, history.versions[0]) == original
    assert service.read_note(path).saved == history.get(v.id)


def test_a_web_save_keeps_the_list_of_replaced_files(notes_root: Path) -> None:
    path = _note(notes_root)
    path.write_text("---\nreplaces:\n- 옛 규칙.pdf\n---\n\n본문\n", encoding="utf-8")
    _save(path, "고친 본문")
    assert service.read_note(path).frontmatter["replaces"] == ["옛 규칙.pdf"]


def test_a_stale_base_is_a_conflict_and_nothing_changes(notes_root: Path) -> None:
    path = _note(notes_root)
    before = path.read_text(encoding="utf-8")
    with pytest.raises(service.NoteConflictError):
        service.save_note(
            path, user_id="u1", user_name=None, base_hash="old", body="x", semester=""
        )
    assert path.read_text(encoding="utf-8") == before
    assert not history_dir(path).exists()


def test_a_hand_edit_on_the_server_is_kept_before_the_next_save(notes_root: Path) -> None:
    path = _note(notes_root)
    _save(path, "웹 1")
    path.write_text("---\ndoc_type: tea_knowledge\n---\n\n손으로 고침\n", encoding="utf-8")
    assert service.read_note(path).saved is None
    _save(path, "웹 2")
    kinds = [x.kind for x in store.load_history(path).versions]
    assert kinds == ["server_edit", "save", "server_edit", "save"]
    assert "손으로 고침" in store.snapshot_text(path, store.load_history(path).versions[2])


def test_limits_and_semester_format(notes_root: Path) -> None:
    path = _note(notes_root)
    for body, semester in [("", ""), ("가" * 100_001, ""), ("본문", "26-1"), ("본문", "2026-3")]:
        with pytest.raises(service.NoteInvalidError):
            _save(path, body, semester)
    _save(path, "본문", "2026")


def test_create_writes_frontmatter_from_the_folder(notes_root: Path) -> None:
    path, v = service.create_note(
        "tea", "백차 가이드", user_id="u1", user_name="총무", body="# 백차", semester=""
    )
    assert path == notes_root / "tea" / "백차_가이드.md"
    note = service.read_note(path)
    assert note.frontmatter["doc_type"] == "tea_knowledge"
    assert [x.kind for x in note.history.versions] == ["create"]
    with pytest.raises(service.NoteExistsError):
        service.create_note(
            "tea", "백차 가이드", user_id="u1", user_name=None, body="x", semester=""
        )


def test_restore_writes_the_old_copy_as_a_new_version(notes_root: Path) -> None:
    path = _note(notes_root)
    first = _save(path, "첫 판")
    _save(path, "둘째 판")
    v = service.restore_note(path, first.id, user_id="u2", user_name="회장", can_see_hidden=False)
    assert "첫 판" in path.read_text(encoding="utf-8")
    assert v.kind == "restore" and v.restored_from == first.id


def test_hide_keeps_the_file_and_only_the_owner_sees_it(notes_root: Path) -> None:
    path = _note(notes_root)
    first = _save(path, "첫 판")
    second = _save(path, "둘째 판")
    with pytest.raises(service.NoteVersionError):
        service.hide_version(path, second.id, user_id="u2")
    service.hide_version(path, first.id, user_id="u2")
    assert (history_dir(path) / first.file).exists()
    history = store.load_history(path)
    assert first.id not in [v.id for v in service.visible_versions(history, can_see_hidden=False)]
    assert first.id in [v.id for v in service.visible_versions(history, can_see_hidden=True)]
    with pytest.raises(service.NoteVersionError):
        service.restore_note(path, first.id, user_id="u2", user_name=None, can_see_hidden=False)
    service.unhide_version(path, first.id, user_id="owner")
    assert not store.load_history(path).get(first.id).hidden  # type: ignore[union-attr]


def test_versions_are_listed_newest_first(notes_root: Path) -> None:
    path = _note(notes_root)
    _save(path, "첫 판")
    history = store.load_history(path)
    assert [v.kind for v in service.visible_versions(history, can_see_hidden=False)] == [
        "save",
        "server_edit",
    ]
