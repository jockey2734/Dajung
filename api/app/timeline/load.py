"""Read and validate data/timeline.yaml, cached until the file changes (2026-12-12).

data/timeline.yaml을 읽고 검증한다. 파일이 바뀔 때까지 캐시 (2026-12-12).

Editing the file on the server shows on the page without a restart: the cache is
keyed by the file's modification time.

서버에서 파일을 고치면 재시작 없이 화면에 반영된다 — 캐시가 파일 수정 시각을 키로 쓴다.
"""

from __future__ import annotations

from pathlib import Path

import yaml
from pydantic import ValidationError

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.timeline.schema import TimelineFile

log = get_logger(__name__)

_cache: dict[Path, tuple[int, TimelineFile]] = {}


class TimelineError(Exception):
    """The timeline file exists but cannot be read or does not fit the format.

    타임라인 파일이 있지만 읽을 수 없거나 형식에 맞지 않는다.
    """


def timeline_path() -> Path:
    return settings.data_dir / settings.timeline_file


def load_timeline() -> TimelineFile | None:
    """The parsed timeline, or None when the file does not exist yet.

    파싱한 타임라인. 파일이 아직 없으면 None.
    """
    path = timeline_path()
    try:
        mtime = path.stat().st_mtime_ns
    except FileNotFoundError:
        return None
    cached = _cache.get(path)
    if cached is not None and cached[0] == mtime:
        return cached[1]
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        timeline = TimelineFile.model_validate(raw)
    except (OSError, UnicodeDecodeError, yaml.YAMLError) as exc:
        log.error("timeline unreadable", path=str(path), error=type(exc).__name__)
        raise TimelineError(str(path)) from exc
    except ValidationError as exc:
        # Locations and messages only: input values may hold people's names.
        # 위치와 메시지만 — 입력값에는 사람 이름이 있을 수 있다.
        problems = [
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors(include_input=False, include_url=False)
        ]
        log.error("timeline invalid", path=str(path), problems=problems)
        raise TimelineError(str(path)) from exc
    _cache[path] = (mtime, timeline)
    return timeline
