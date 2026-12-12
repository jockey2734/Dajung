"""Read data/hall_of_fame.yaml, cached until the file changes (2026-12-12).

data/hall_of_fame.yaml을 읽는다. 파일이 바뀔 때까지 캐시 (2026-12-12).
"""

from __future__ import annotations

from pathlib import Path

from api.app.core.config import settings
from api.app.core.yaml_file import YamlFile
from api.app.hall_of_fame.schema import HallOfFameFile


def hall_of_fame_path() -> Path:
    return settings.data_dir / settings.hall_of_fame_file


_file = YamlFile("hall of fame", HallOfFameFile, hall_of_fame_path)


def load_hall_of_fame() -> HallOfFameFile | None:
    """The parsed file, or None when it does not exist yet.

    파싱한 파일. 아직 없으면 None.
    """
    return _file.load()
