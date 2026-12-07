"""Tests for scripts/backup.sh, run against a fake docker on PATH.

PATH에 가짜 docker를 두고 scripts/backup.sh를 검증한다.
"""

from __future__ import annotations

import fcntl
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "backup.sh"

# Answers just the docker calls backup.sh makes; logs every call.
# backup.sh가 부르는 docker 호출에만 답하고 모든 호출을 기록한다.
FAKE_DOCKER = r"""#!/usr/bin/env bash
echo "$*" >>"$FAKE_DOCKER_LOG"
args="$*"
case "$args" in
  *"-v ok="*)
    cat >/dev/null
    [[ -n "${FAKE_FAIL_RECORD:-}" ]] && exit 2
    : ;;
  *"exec -T postgres sh -c"*pg_dump*)
    [[ -n "${FAKE_FAIL_PGDUMP:-}" ]] && exit 3
    printf 'PGDMP-fake' ;;
  *"exec -T postgres pg_restore --list"*) cat >/dev/null ;;
  *"exec -T postgres sh -c"*psql*) echo 0008 ;;
  *"exec -T api python -c"*" list") echo dajung ;;
  *"exec -T api python -c"*" create dajung") echo snap1 ;;
  *"exec -T api python -c"*" count dajung") echo 788 ;;
  *"exec -T api python -c"*" delete dajung snap1") ;;
  *" cp qdrant:/qdrant/snapshots/dajung/snap1 "*) printf 'SNAP' >"${@: -1}" ;;
  *) echo "unexpected docker call: $args" >&2; exit 99 ;;
esac
"""


@pytest.fixture
def env(tmp_path: Path) -> dict[str, str]:
    """Fake repo, backup folder and docker for one run.

    한 번 실행에 쓸 가짜 저장소·백업 폴더·docker.
    """
    if shutil.which("rsync") is None or shutil.which("flock") is None:
        pytest.skip("rsync and flock are required")
    repo = tmp_path / "repo"
    (repo / "data").mkdir(parents=True)
    (repo / "data" / "a.txt").write_text("club doc")
    (repo / ".env").write_text("DAJUNG_JWT_SECRET=fake\n")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    docker = bin_dir / "docker"
    docker.write_text(FAKE_DOCKER)
    docker.chmod(0o755)
    return {
        **os.environ,
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
        "DAJUNG_REPO": str(repo),
        "DAJUNG_BACKUP_DIR": str(tmp_path / "backups"),
        "DAJUNG_BACKUP_MIN_FREE_GB": "0",
        "FAKE_DOCKER_LOG": str(tmp_path / "docker.log"),
    }


def _run(env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=False
    )


def _backups(env: dict[str, str]) -> list[Path]:
    return sorted(p for p in Path(env["DAJUNG_BACKUP_DIR"]).iterdir() if p.is_dir())


def _records(env: dict[str, str]) -> list[str]:
    """Trailing args of each backup_runs insert: "<ok> <name> <note>".

    backup_runs 기록 호출마다 끝 인자: "<ok> <name> <note>".
    """
    log = Path(env["FAKE_DOCKER_LOG"])
    lines = log.read_text().splitlines() if log.exists() else []
    return [line.split('-v note="$3" sh ', 1)[1] for line in lines if "-v ok=" in line]


def test_backup_writes_complete_owner_only_folder(env: dict[str, str]) -> None:
    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    [folder] = _backups(env)
    assert (folder / "postgres.dump").read_text() == "PGDMP-fake"
    assert (folder / "qdrant-dajung.snapshot").read_text() == "SNAP"
    assert (folder / "data" / "a.txt").read_text() == "club doc"
    assert (folder / "env").stat().st_mode & 0o777 == 0o600
    assert Path(env["DAJUNG_BACKUP_DIR"]).stat().st_mode & 0o777 == 0o700
    manifest = (folder / "MANIFEST").read_text()
    assert "alembic: 0008" in manifest
    assert "postgres.dump" in manifest
    assert "qdrant-dajung.snapshot" in manifest
    assert "qdrant_points: dajung 788" in manifest
    assert "data_files: 1" in manifest
    # The snapshot is removed from the Qdrant container after copying.
    # 복사한 뒤 Qdrant 컨테이너의 스냅샷은 지운다.
    assert "delete dajung snap1" in Path(env["FAKE_DOCKER_LOG"]).read_text()
    assert _records(env) == [f"true {folder.name} "]


def test_backup_keeps_newest_and_hard_links_unchanged_data(env: dict[str, str]) -> None:
    backup_dir = Path(env["DAJUNG_BACKUP_DIR"])
    src = Path(env["DAJUNG_REPO"]) / "data" / "a.txt"
    for stamp in ("2026-01-01_0200", "2026-01-02_0200", "2026-01-03_0200"):
        (backup_dir / stamp / "data").mkdir(parents=True)
        shutil.copy2(src, backup_dir / stamp / "data" / "a.txt")

    result = _run({**env, "DAJUNG_BACKUP_KEEP": "2"})

    assert result.returncode == 0, result.stdout + result.stderr
    old, new = _backups(env)
    assert old.name == "2026-01-03_0200"
    assert (new / "data" / "a.txt").stat().st_ino == (old / "data" / "a.txt").stat().st_ino


def test_backup_failure_leaves_no_folder(env: dict[str, str]) -> None:
    result = _run({**env, "FAKE_FAIL_PGDUMP": "1"})

    assert result.returncode != 0
    assert _backups(env) == []
    assert "FAILED" in result.stdout
    [record] = _records(env)
    assert record.startswith("false ")


def test_backup_refuses_to_run_twice_at_once(env: dict[str, str]) -> None:
    backup_dir = Path(env["DAJUNG_BACKUP_DIR"])
    backup_dir.mkdir()
    with (backup_dir / ".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        result = _run(env)

    assert result.returncode != 0
    assert "another backup is running" in result.stdout
    assert _backups(env) == []
    # The running backup records itself; the blocked one must not show as a failure.
    # 실행 중인 백업이 스스로 기록하므로 막힌 실행은 실패로 남기지 않는다.
    assert _records(env) == []


def test_backup_low_disk_is_recorded_as_failure(env: dict[str, str]) -> None:
    result = _run({**env, "DAJUNG_BACKUP_MIN_FREE_GB": "999999"})

    assert result.returncode != 0
    [record] = _records(env)
    assert record.startswith("false ")
    assert "GB free" in record


def test_backup_succeeds_even_if_recording_fails(env: dict[str, str]) -> None:
    result = _run({**env, "FAKE_FAIL_RECORD": "1"})

    assert result.returncode == 0, result.stdout + result.stderr
    assert len(_backups(env)) == 1
    assert "could not record this run" in result.stdout
