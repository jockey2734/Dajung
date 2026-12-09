"""One ingest at a time across threads and processes (ADR-035 follow-up).

Every ingest reads the whole manifest, works, then writes the whole manifest
back, so two overlapping runs lose one run's entries. The writers are the 정보
re-index, admin uploads, admin deletes (server threads) and `dajung ingest`
(a separate process via `docker compose exec`). An flock on a file next to the
manifest makes them take turns; a thread lock could not see the CLI process.

인제스트는 프로세스·스레드를 가리지 않고 한 번에 하나만 (ADR-035 후속).

인제스트마다 매니페스트 전체를 읽고, 일하고, 전체를 다시 쓰므로 둘이 겹치면 한쪽
항목이 사라진다. 쓰는 쪽은 정보 재색인·관리자 업로드·관리자 삭제(서버 스레드)와
`dajung ingest`(`docker compose exec`로 도는 별도 프로세스)다. 매니페스트 옆 파일에
flock을 걸어 차례로 돌게 한다. 스레드 잠금으로는 CLI 프로세스가 안 보인다.
"""

from __future__ import annotations

import fcntl
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from api.app.core.config import settings
from api.app.core.logging import get_logger

log = get_logger(__name__)


def lock_path() -> Path:
    """The lock file beside the manifest: data/.ingest_manifest.json.lock.

    매니페스트 옆 잠금 파일: data/.ingest_manifest.json.lock.
    """
    manifest = settings.manifest_path
    return manifest.with_name(manifest.name + ".lock")


@contextmanager
def ingest_lock() -> Iterator[None]:
    """Hold the shared ingest lock, waiting for a running ingest to finish first.

    공용 인제스트 잠금을 잡는다. 다른 인제스트가 돌고 있으면 끝날 때까지 기다린다.
    """
    path = lock_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    # Each holder opens its own file description, so threads in one process
    # block each other as well as other processes. The OS drops the lock if
    # the holder dies, so a crash never leaves it stuck.
    # 잡는 쪽마다 파일을 따로 열어, 같은 프로세스의 스레드끼리도 다른 프로세스처럼
    # 서로 막는다. 잡은 쪽이 죽으면 OS가 잠금을 풀어 멈춘 채로 남지 않는다.
    with path.open("a") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            log.info("ingest waiting for another ingest to finish")
            fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)
