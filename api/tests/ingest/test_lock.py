"""Shared ingest lock: one manifest writer at a time (ADR-035 follow-up).

공용 인제스트 잠금: 매니페스트를 쓰는 쪽은 한 번에 하나 (ADR-035 후속).
"""

from __future__ import annotations

import fcntl
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from api.app import documents
from api.app.core.config import settings
from api.app.ingest import pipeline
from api.app.ingest.lock import ingest_lock, lock_path


@pytest.fixture(autouse=True)
def _tmp_manifest(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "manifest_path", tmp_path / ".ingest_manifest.json")


def _is_locked() -> bool:
    """Probe the lock from a fresh file description without waiting.

    새 파일 기술자로 기다리지 않고 잠금 여부를 본다.
    """
    with lock_path().open("a") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
        fcntl.flock(handle, fcntl.LOCK_UN)
        return False


def test_lock_file_sits_beside_the_manifest() -> None:
    assert lock_path() == settings.manifest_path.with_name(".ingest_manifest.json.lock")


def test_second_thread_waits_for_the_first() -> None:
    order: list[str] = []
    holding = threading.Event()
    release = threading.Event()

    def first() -> None:
        with ingest_lock():
            order.append("first in")
            holding.set()
            release.wait(5)
            order.append("first out")

    def second() -> None:
        holding.wait(5)
        with ingest_lock():
            order.append("second in")

    a = threading.Thread(target=first)
    b = threading.Thread(target=second)
    a.start()
    b.start()
    holding.wait(5)
    time.sleep(0.2)
    # The second thread is still waiting while the first holds the lock.
    # 첫 스레드가 잠금을 쥔 동안 둘째 스레드는 아직 기다린다.
    assert order == ["first in"]
    release.set()
    a.join(5)
    b.join(5)
    assert order == ["first in", "first out", "second in"]


def test_another_process_cannot_take_it_meanwhile() -> None:
    # `dajung ingest` runs as a separate process (docker compose exec).
    # `dajung ingest`는 별도 프로세스로 돈다 (docker compose exec).
    probe = (
        "import fcntl, sys\n"
        "h = open(sys.argv[1], 'a')\n"
        "try:\n"
        "    fcntl.flock(h, fcntl.LOCK_EX | fcntl.LOCK_NB)\n"
        "except BlockingIOError:\n"
        "    sys.exit(3)\n"
    )
    with ingest_lock():
        held = subprocess.run([sys.executable, "-c", probe, str(lock_path())], check=False)
    free = subprocess.run([sys.executable, "-c", probe, str(lock_path())], check=False)
    assert held.returncode == 3
    assert free.returncode == 0


def test_lock_is_released_after_an_error() -> None:
    with pytest.raises(RuntimeError), ingest_lock():
        raise RuntimeError("ingest failed")
    assert not _is_locked()


def test_ingest_run_holds_the_lock(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    seen: list[bool] = []

    def fake(
        paths: list[Path], *, rebuild: bool, dry_run: bool, force: bool = False
    ) -> pipeline.IngestReport:
        seen.append(_is_locked())
        return pipeline.IngestReport()

    monkeypatch.setattr(pipeline, "_run_ingest_paths_unlocked", fake)
    pipeline.run_ingest_file(tmp_path / "a.md")
    assert seen == [True]
    assert not _is_locked()


def test_dry_run_does_not_wait_for_the_lock(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    seen: list[bool] = []

    def fake(
        paths: list[Path], *, rebuild: bool, dry_run: bool, force: bool = False
    ) -> pipeline.IngestReport:
        seen.append(dry_run)
        return pipeline.IngestReport()

    monkeypatch.setattr(pipeline, "_run_ingest_paths_unlocked", fake)
    # Held elsewhere: a dry run must still go straight through.
    # 다른 곳이 잠금을 쥐고 있어도 예행연습은 바로 지나간다.
    with ingest_lock():
        pipeline.run_ingest_file(tmp_path / "a.md", dry_run=True)
    assert seen == [True]


def test_delete_updates_the_manifest_under_the_lock(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[bool] = []
    monkeypatch.setattr(documents, "_delete_locked", lambda doc_id: seen.append(_is_locked()))
    monkeypatch.setattr(documents, "refresh_after_change", lambda: None)
    documents.delete_document("doc-1")
    assert seen == [True]
    assert not _is_locked()
