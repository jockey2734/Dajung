"""Hand-edited YAML files on the server, validated and cached by mtime (2026-12-12).

서버에서 손으로 고치는 YAML 파일. 검증하고 수정 시각으로 캐시한다 (2026-12-12).

Shared by the 연혁 timeline and the 명예의 전당: each is a file under data/ that the
operator edits directly, so an edit shows on the next request without a restart,
and a typo becomes a clear error instead of a crash.

연혁 타임라인과 명예의 전당이 함께 쓴다. 둘 다 운영자가 직접 고치는 data/ 아래
파일이라, 고치면 재시작 없이 다음 요청에 반영되고, 오타는 서버를 죽이지 않고 분명한
오류가 된다.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import yaml
from pydantic import BaseModel, ValidationError

from api.app.core.logging import get_logger

log = get_logger(__name__)


class YamlFileError(Exception):
    """The file exists but cannot be read or does not fit its format.

    파일이 있지만 읽을 수 없거나 형식에 맞지 않는다.
    """


class YamlFile[M: BaseModel]:
    def __init__(self, name: str, model: type[M], path: Callable[[], Path]) -> None:
        self._name = name
        self._model = model
        self._path = path
        self._cache: dict[Path, tuple[int, M]] = {}

    def load(self) -> M | None:
        """The parsed file, or None when it does not exist yet.

        파싱한 파일. 아직 없으면 None.
        """
        path = self._path()
        try:
            mtime = path.stat().st_mtime_ns
        except FileNotFoundError:
            return None
        cached = self._cache.get(path)
        if cached is not None and cached[0] == mtime:
            return cached[1]
        try:
            raw = yaml.safe_load(path.read_text(encoding="utf-8"))
            parsed = self._model.model_validate(raw)
        except (OSError, UnicodeDecodeError, yaml.YAMLError) as exc:
            log.error(f"{self._name} unreadable", path=str(path), error=type(exc).__name__)
            raise YamlFileError(str(path)) from exc
        except ValidationError as exc:
            # Locations and messages only: input values hold people's names and stories.
            # 위치와 메시지만 — 입력값에는 사람 이름과 이야기가 있다.
            problems = [
                f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
                for error in exc.errors(include_input=False, include_url=False)
            ]
            log.error(f"{self._name} invalid", path=str(path), problems=problems)
            raise YamlFileError(str(path)) from exc
        self._cache[path] = (mtime, parsed)
        return parsed
