"""Tests for scripts/ingest_weekly.sh, run against a fake docker on PATH.

PATH에 가짜 docker를 두고 scripts/ingest_weekly.sh를 검증한다.
"""

from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "ingest_weekly.sh"

KNOWN_ERRORS = """scanned: 10
skipped (manifest): 9
upserted chunks: 3
errors: 3
  hall_of_fame.yaml: UnsupportedFormatError: unsupported extension
  timeline.yaml: UnsupportedFormatError: unsupported extension
  25ba498b-65b6-4093-a1d6-1cc63fca854a: UnsupportedFormatError: unsupported
"""

# Answers the single docker call and records every call.
# docker 호출 하나에 답하고 모든 호출을 기록한다.
FAKE_DOCKER = r"""#!/usr/bin/env bash
echo "$*" >>"$FAKE_DOCKER_LOG"
[[ -n "${FAKE_CALL_TIME:-}" ]] && date +%s >"$FAKE_CALL_TIME"
[[ -n "${FAKE_SLEEP:-}" ]] && sleep "$FAKE_SLEEP"
cat "${FAKE_INGEST_OUTPUT:-/dev/null}"
exit "${FAKE_DOCKER_EXIT:-0}"
"""


@pytest.fixture
def env(tmp_path: Path) -> dict[str, str]:
    """Fake repo, ingest output and docker for one run.

    한 번 실행에 쓸 가짜 저장소·ingest 출력·docker.
    """
    repo = tmp_path / "repo"
    (repo / "data").mkdir(parents=True)
    (repo / "data" / "a.txt").write_text("club doc")
    (repo / "data" / ".ingest_manifest.json").write_text("{}")
    old = time.time() - 3600
    for path in (repo / "data", repo / "data" / "a.txt", repo / "data" / ".ingest_manifest.json"):
        os.utime(path, (old, old))
    (repo / "compose.yml").write_text("services: {}\n")
    output = tmp_path / "output.txt"
    output.write_text(KNOWN_ERRORS)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    docker = bin_dir / "docker"
    docker.write_text(FAKE_DOCKER)
    docker.chmod(0o755)
    return {
        **os.environ,
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
        "DAJUNG_REPO": str(repo),
        "DAJUNG_INGEST_STAMP": str(repo / ".ingest_weekly.stamp"),
        "FAKE_DOCKER_LOG": str(tmp_path / "docker.log"),
        "FAKE_INGEST_OUTPUT": str(output),
        "FAKE_CALL_TIME": str(tmp_path / "call_time"),
    }


def _run(env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=False
    )


def _calls(env: dict[str, str]) -> list[str]:
    log = Path(env["FAKE_DOCKER_LOG"])
    return log.read_text().splitlines() if log.exists() else []


def _stamp(env: dict[str, str]) -> Path:
    return Path(env["DAJUNG_INGEST_STAMP"])


def _age_stamp(env: dict[str, str], seconds: int = 60) -> None:
    stamp = _stamp(env)
    stamp.touch()
    old = time.time() - seconds
    os.utime(stamp, (old, old))


def test_first_run_indexes_and_writes_stamp(env: dict[str, str]) -> None:
    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    assert len(_calls(env)) == 1
    assert _stamp(env).exists()


def test_skips_when_nothing_changed(env: dict[str, str]) -> None:
    _age_stamp(env, seconds=0)

    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    assert _calls(env) == []
    assert "skip" in result.stdout


def test_new_file_runs_and_updates_stamp(env: dict[str, str]) -> None:
    _age_stamp(env)
    before = _stamp(env).stat().st_mtime
    (Path(env["DAJUNG_REPO"]) / "data" / "new.txt").write_text("new")

    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    assert len(_calls(env)) == 1
    assert _stamp(env).stat().st_mtime >= before


def test_hidden_file_change_is_ignored(env: dict[str, str]) -> None:
    _age_stamp(env)
    (Path(env["DAJUNG_REPO"]) / "data" / ".ingest_manifest.json").write_text("changed")

    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    assert _calls(env) == []


def test_deletion_in_directory_runs(env: dict[str, str]) -> None:
    data = Path(env["DAJUNG_REPO"]) / "data"
    sub = data / "sub"
    sub.mkdir()
    victim = sub / "old.txt"
    victim.write_text("old")
    old = time.time() - 3600
    for path in (data, sub, victim):
        os.utime(path, (old, old))
    _age_stamp(env)
    victim.unlink()

    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    assert len(_calls(env)) == 1


def test_known_errors_pass_and_update_stamp(env: dict[str, str]) -> None:
    result = _run(env)

    assert result.returncode == 0, result.stdout + result.stderr
    assert _stamp(env).exists()
    assert "errors: 3 (known)" in result.stdout


def test_unexpected_error_fails_without_stamp(env: dict[str, str]) -> None:
    output = Path(env["FAKE_INGEST_OUTPUT"])
    output.write_text("upserted chunks: 1\nerrors: 1\n  other.yaml: boom\n")

    result = _run(env)

    assert result.returncode != 0
    assert not _stamp(env).exists()


def test_docker_failure_fails_without_stamp(env: dict[str, str]) -> None:
    result = _run({**env, "FAKE_DOCKER_EXIT": "7"})

    assert result.returncode != 0
    assert not _stamp(env).exists()


def test_stamp_mtime_is_start_time(env: dict[str, str]) -> None:
    result = _run({**env, "FAKE_SLEEP": "2"})

    assert result.returncode == 0, result.stdout + result.stderr
    call_time = int(Path(env["FAKE_CALL_TIME"]).read_text().strip())
    assert abs(int(_stamp(env).stat().st_mtime) - call_time) <= 1
