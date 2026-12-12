"""Read and validate data/timeline.yaml, cached until the file changes (2026-12-12).

data/timeline.yaml을 읽고 검증한다. 파일이 바뀔 때까지 캐시 (2026-12-12).

Editing the file on the server shows on the page without a restart: the cache is
keyed by the file's modification time.

서버에서 파일을 고치면 재시작 없이 화면에 반영된다 — 캐시가 파일 수정 시각을 키로 쓴다.
"""

from __future__ import annotations

from pathlib import Path

from api.app.core.config import settings
from api.app.core.yaml_file import YamlFile, YamlFileError
from api.app.timeline.schema import TimelineFile

# Kept as the timeline's own name for callers and tests.
# 호출하는 쪽과 테스트를 위해 타임라인 이름으로 둔다.
TimelineError = YamlFileError


def timeline_path() -> Path:
    return settings.data_dir / settings.timeline_file


_file = YamlFile("timeline", TimelineFile, timeline_path)


def load_timeline() -> TimelineFile | None:
    """The parsed timeline, or None when the file does not exist yet.

    파싱한 타임라인. 파일이 아직 없으면 None.
    """
    return _file.load()
