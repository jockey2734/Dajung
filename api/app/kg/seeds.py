"""Reviewed lists for the document graph — data/graph/seeds.yaml (ADR-031).

문서 그래프용 검토 목록 — data/graph/seeds.yaml (ADR-031).
The real file holds club words and real file paths, so it lives under data/ (never
committed); prompts/seeds.example.yaml shows the format with made-up values. Error
messages name series and positions, never file paths.
실제 파일은 동아리 용어와 실제 파일 경로를 담으므로 data/ 아래(커밋 금지)에 두고,
prompts/seeds.example.yaml이 지어낸 값으로 형식을 보여 준다. 오류 문구에는 시리즈
이름과 순번만 넣고 파일 경로는 넣지 않는다.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)

_Word = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
_SEMESTER = re.compile(r"^20\d{2}-[12]$")
_WORD_KINDS = ("role", "event", "name")


def _semester_key(label: str) -> tuple[int, int]:
    year, term = label.split("-")
    return int(year), int(term)


class OtherName(BaseModel):
    """Another name for a listed word — search only, never rewritten (ADR-031).

    목록 단어의 다른 이름 — 검색 전용, 절대 치환하지 않는다 (ADR-031).
    """

    model_config = ConfigDict(extra="forbid", populate_by_name=True, frozen=True)

    word: _Word
    of: _Word
    relation: Literal["former", "parallel"]
    from_: str | None = Field(default=None, alias="from")
    to: str | None = None
    note: _Word | None = None

    @field_validator("from_", "to")
    @classmethod
    def _semester_label(cls, value: str | None) -> str | None:
        if value is not None and not _SEMESTER.match(value):
            raise ValueError(f"semester must look like 2025-1, got {value!r}")
        return value

    @model_validator(mode="after")
    def _consistent(self) -> OtherName:
        if self.word == self.of:
            raise ValueError(f"other name {self.word!r} points at itself")
        if self.from_ and self.to and _semester_key(self.from_) > _semester_key(self.to):
            raise ValueError(f"other name {self.word!r}: from {self.from_} is after to {self.to}")
        return self


class Series(BaseModel):
    """Editions of one document, oldest first.

    한 문서의 판들, 오래된 것부터.
    history=True: every file but the newest is a past edition (rules); False: the
    newest only ranks first (handover notes).
    history=True: 최신 외 파일은 지난 판(회칙). False: 최신 판만 앞세운다(인수인계).
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: _Word
    history: bool
    files: list[_Word] = Field(min_length=1)

    @model_validator(mode="after")
    def _no_repeats(self) -> Series:
        seen: set[str] = set()
        for position, file in enumerate(self.files, start=1):
            if file in seen:
                raise ValueError(f"series {self.name!r}: file #{position} is listed twice")
            seen.add(file)
        return self


class SeedsFile(BaseModel):
    """Validated data/graph/seeds.yaml.

    검증된 data/graph/seeds.yaml.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    roles: list[_Word] = Field(default_factory=list)
    events: list[_Word] = Field(default_factory=list)
    names: list[_Word] = Field(default_factory=list)
    other_names: list[OtherName] = Field(default_factory=list)
    series: list[Series] = Field(default_factory=list)

    def word_kinds(self) -> dict[str, str]:
        """Listed word → node kind ("role" | "event" | "name").

        목록 단어 → 노드 종류.
        """
        lists = (self.roles, self.events, self.names)
        return {
            word: kind for kind, words in zip(_WORD_KINDS, lists, strict=True) for word in words
        }

    @model_validator(mode="after")
    def _unambiguous(self) -> SeedsFile:
        seen: dict[str, str] = {}
        for kind, words in zip(_WORD_KINDS, (self.roles, self.events, self.names), strict=True):
            for word in words:
                if word in seen:
                    raise ValueError(f"word {word!r} is listed twice ({seen[word]}, {kind})")
                seen[word] = kind
        names = [series.name for series in self.series]
        repeated = sorted({name for name in names if names.count(name) > 1})
        if repeated:
            raise ValueError(f"series name listed twice: {repeated}")
        owner: dict[str, str] = {}
        for series in self.series:
            for position, file in enumerate(series.files, start=1):
                if file in owner:
                    raise ValueError(
                        f"series {series.name!r}: file #{position} is already in series "
                        f"{owner[file]!r}"
                    )
                owner[file] = series.name
        return self


def parse_seeds(raw: Any, known_words: frozenset[str] = frozenset()) -> SeedsFile:
    """Validate parsed YAML; every other name must point at a listed word.

    파싱된 YAML을 검증한다. 다른 이름은 목록 단어를 가리켜야 한다.
    known_words: words listed elsewhere (prompts/terms.yaml).
    known_words: 다른 곳(prompts/terms.yaml)에 있는 단어.
    """
    try:
        seeds = SeedsFile.model_validate(raw or {})
    except ValidationError as exc:
        # pydantic appends the offending input (file paths included); keep messages only.
        # pydantic은 문제 입력(파일 경로 포함)을 덧붙인다 — 메시지만 남긴다.
        raise ValueError("; ".join(_error_text(error) for error in exc.errors())) from None
    listed = set(seeds.word_kinds()) | known_words
    for other in seeds.other_names:
        if other.of not in listed:
            raise ValueError(
                f"other name {other.word!r} points at {other.of!r}, which is not listed"
            )
    return seeds


def _error_text(error: Any) -> str:
    where = ".".join(str(part) for part in error["loc"])
    return f"{where}: {error['msg']}" if where else str(error["msg"])


def load_seeds(path: Path, known_words: frozenset[str] = frozenset()) -> SeedsFile | None:
    """Load the seeds file; None when it does not exist (fresh checkout).

    seeds 파일을 읽는다. 없으면(새 체크아웃) None.
    """
    if not path.exists():
        return None
    try:
        return parse_seeds(yaml.safe_load(path.read_text(encoding="utf-8")), known_words)
    except (ValueError, yaml.YAMLError) as exc:
        raise ValueError(f"invalid graph list {path.name}: {exc}") from exc
