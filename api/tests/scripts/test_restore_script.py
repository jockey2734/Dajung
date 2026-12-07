"""Tests for scripts/restore.sh, run against a fake docker on PATH.

PATH에 가짜 docker를 두고 scripts/restore.sh를 검증한다.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "restore.sh"

# Answers just the docker calls restore.sh makes; logs every call.
# restore.sh가 부르는 docker 호출에만 답하고 모든 호출을 기록한다.
FAKE_DOCKER = r"""#!/usr/bin/env bash
echo "$*" >>"$FAKE_DOCKER_LOG"
args="$*"
case "$args" in
  *"-v ok="*) cat >/dev/null ;;
  *" down -v --remove-orphans") ;;
  *" up -d --wait postgres qdrant") ;;
  *" ps -q --status running "*) echo cid123 ;;
  *" stop api web"|*" start api web") ;;
  *"exec -T postgres sh -c"*"pg_restore -U"*) cat >/dev/null ;;
  *"exec -T postgres pg_restore --data-only -f -")
    cat >/dev/null
    printf 'SET x;\nCOPY public.users (id) FROM stdin;\n1\n2\n\\.\n'
    printf 'COPY public.alembic_version (version_num) FROM stdin;\n0008\n\\.\n' ;;
  *"exec -T postgres sh -c"*"select version_num"*) echo 0008 ;;
  *"exec -T postgres sh -c"*psql*)
    printf '%s\n' "${FAKE_ROWS:-public.alembic_version|1
public.users|2}" ;;
  *"run --rm --network "*"_backnet"*" upload dajung /backup/qdrant-dajung.snapshot") echo 823 ;;
  *"run --rm --network "*"_backnet"*" count dajung") echo 823 ;;
  *) echo "unexpected docker call: $args" >&2; exit 99 ;;
esac
"""


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


@pytest.fixture
def env(tmp_path: Path) -> dict[str, str]:
    """Fake repo, one backup folder and docker.

    가짜 저장소·백업 폴더 하나·docker.
    """
    if shutil.which("rsync") is None:
        pytest.skip("rsync is required")
    repo = tmp_path / "repo"
    (repo / "data").mkdir(parents=True)
    backup = tmp_path / "backups" / "2026-12-07_0200"
    (backup / "data").mkdir(parents=True)
    (backup / "data" / "a.txt").write_text("club doc")
    (backup / "env").write_text("DAJUNG_JWT_SECRET=fake\n")
    dump = backup / "postgres.dump"
    dump.write_text("PGDMP-fake")
    snap = backup / "qdrant-dajung.snapshot"
    snap.write_text("SNAP")
    (backup / "MANIFEST").write_text(
        "alembic: 0008\n"
        "collections: dajung\n"
        "qdrant_points: dajung 823\n"
        "data_files: 1\n"
        f"10 {_sha(dump)} postgres.dump\n"
        f"4 {_sha(snap)} qdrant-dajung.snapshot\n"
    )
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
        "FAKE_DOCKER_LOG": str(tmp_path / "docker.log"),
        "BACKUP": str(backup),
    }


def _run(env: dict[str, str], *args: str, answer: str = "") -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["bash", str(SCRIPT), *args],
        env=env,
        input=answer,
        capture_output=True,
        text=True,
        check=False,
    )


def _calls(env: dict[str, str]) -> list[str]:
    log = Path(env["FAKE_DOCKER_LOG"])
    return log.read_text().splitlines() if log.exists() else []


def _records(env: dict[str, str]) -> list[str]:
    """Trailing args of each backup_runs insert: "<ok> <name> <note>".

    backup_runs 기록 호출마다 끝 인자: "<ok> <name> <note>".
    """
    return [c.split('-v note="$3" sh ', 1)[1] for c in _calls(env) if "-v ok=" in c]


def test_check_restores_newest_backup_into_throwaway_project_only(env: dict[str, str]) -> None:
    result = _run(env, "check")

    assert result.returncode == 0, result.stdout + result.stderr
    assert "RESTORE CHECK OK: 2026-12-07_0200" in result.stdout
    compose_calls = [c for c in _calls(env) if c.startswith("compose") and "-v ok=" not in c]
    assert compose_calls
    # check mode must never touch the live project, except for recording its own result.
    # check 모드는 자기 결과 기록 말고는 라이브 프로젝트를 절대 건드리면 안 된다.
    assert all(c.startswith("compose -p dajung-restorecheck ") for c in compose_calls)
    [record_call] = [c for c in _calls(env) if "-v ok=" in c]
    assert record_call.startswith("compose -p dajung ")
    assert "exec -T postgres" in record_call
    assert _records(env) == ["true 2026-12-07_0200 "]
    assert all("--network dajung-restorecheck_backnet" in c for c in _calls(env) if " run " in c)
    # Torn down before (leftovers) and after the run.
    # 실행 전(남은 것)과 실행 후 모두 정리한다.
    assert sum("down -v" in c for c in compose_calls) == 2


def test_check_refuses_backup_with_bad_checksum(env: dict[str, str]) -> None:
    (Path(env["BACKUP"]) / "postgres.dump").write_text("PGDMP-corrupt")

    result = _run(env, "check", env["BACKUP"])

    assert result.returncode != 0
    assert "checksum mismatch: postgres.dump" in result.stdout
    # Nothing is restored; only the failure is recorded.
    # 아무것도 복구하지 않고 실패만 기록한다.
    assert not any("pg_restore" in c or " up " in c for c in _calls(env))
    assert _records(env) == ["false 2026-12-07_0200 checksum mismatch: postgres.dump"]


def test_check_reports_row_mismatch_and_still_tears_down(env: dict[str, str]) -> None:
    result = _run({**env, "FAKE_ROWS": "public.alembic_version|1\npublic.users|1"}, "check")

    assert result.returncode != 0
    assert "MISMATCH postgres rows" in result.stdout
    calls = _calls(env)
    last_restore = max(i for i, c in enumerate(calls) if "pg_restore" in c)
    assert any(c.endswith("down -v --remove-orphans") for c in calls[last_restore:])
    [record] = _records(env)
    assert record.startswith("false 2026-12-07_0200 RESTORE CHECK found mismatches")


def test_live_without_confirmation_changes_nothing(env: dict[str, str]) -> None:
    result = _run(env, "live", env["BACKUP"], answer="no\n")

    assert result.returncode != 0
    assert "not confirmed" in result.stdout
    assert not any(" stop " in c or "pg_restore" in c for c in _calls(env))
    assert not (Path(env["DAJUNG_REPO"]) / "data" / "a.txt").exists()


def test_live_restores_everything_and_restarts_services(env: dict[str, str]) -> None:
    repo = Path(env["DAJUNG_REPO"])

    result = _run(env, "live", env["BACKUP"], answer="RESTORE\n")

    assert result.returncode == 0, result.stdout + result.stderr
    calls = _calls(env)
    assert all(c.startswith("compose -p dajung ") for c in calls if c.startswith("compose"))
    assert not any("down" in c for c in calls)
    assert _records(env) == []
    stop = next(i for i, c in enumerate(calls) if c.endswith("stop api web"))
    start = next(i for i, c in enumerate(calls) if c.endswith("start api web"))
    restore = next(i for i, c in enumerate(calls) if "pg_restore -U" in c)
    assert stop < restore < start
    assert (repo / "data" / "a.txt").read_text() == "club doc"
    # .env is restored only when missing.
    # .env는 없을 때만 복구한다.
    assert (repo / ".env").read_text() == "DAJUNG_JWT_SECRET=fake\n"


def test_live_keeps_existing_env(env: dict[str, str]) -> None:
    repo = Path(env["DAJUNG_REPO"])
    (repo / ".env").write_text("CURRENT=1\n")

    result = _run(env, "live", env["BACKUP"], answer="RESTORE\n")

    assert result.returncode == 0, result.stdout + result.stderr
    assert (repo / ".env").read_text() == "CURRENT=1\n"
