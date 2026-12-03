"""Reviewed graph lists (data/graph/seeds.yaml) — validation. Made-up words only.

문서 그래프 검토 목록 — 검증. 지어낸 단어만 쓴다.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml

from api.app.kg.seeds import load_seeds, parse_seeds

_EXAMPLE = Path("prompts/seeds.example.yaml")


def _base(**extra: Any) -> dict[str, Any]:
    raw: dict[str, Any] = {"roles": ["가상부"], "events": ["예시행사"], "names": ["예시공간"]}
    raw.update(extra)
    return raw


def test_example_file_loads() -> None:
    seeds = load_seeds(_EXAMPLE)
    assert seeds is not None
    assert seeds.word_kinds() == {
        "가상부": "role",
        "예시단": "role",
        "예시행사": "event",
        "예시공간": "name",
    }
    former = seeds.other_names[0]
    assert (former.word, former.of, former.relation) == ("옛가상부", "가상부", "former")
    assert (former.from_, former.to) == ("2098-1", "2098-2")
    assert seeds.series[0].history is True
    assert seeds.series[0].files == ["예시폴더/예시규칙_2098.pdf", "예시폴더/예시규칙_2099.pdf"]


@pytest.mark.parametrize(
    "bad",
    [
        _base(unknown=[]),
        _base(events=["가상부"]),
        _base(other_names=[{"word": "가상부", "of": "가상부", "relation": "parallel"}]),
        _base(
            other_names=[
                {
                    "word": "옛것",
                    "of": "가상부",
                    "relation": "former",
                    "from": "2099-2",
                    "to": "2099-1",
                }
            ]
        ),
        _base(
            other_names=[{"word": "옛것", "of": "가상부", "relation": "former", "from": "2099-3"}]
        ),
        _base(other_names=[{"word": "옛것", "of": "가상부", "relation": "renamed"}]),
        _base(roles=[" "]),
        _base(series=[{"name": "규칙", "history": True, "files": ["a.pdf", "a.pdf"]}]),
        _base(
            series=[
                {"name": "규칙", "history": True, "files": ["a.pdf"]},
                {"name": "규칙", "history": False, "files": ["b.pdf"]},
            ]
        ),
        _base(
            series=[
                {"name": "규칙", "history": True, "files": ["a.pdf"]},
                {"name": "안내", "history": False, "files": ["a.pdf"]},
            ]
        ),
    ],
)
def test_bad_lists_are_rejected(bad: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        parse_seeds(bad)


def test_other_name_must_point_at_a_listed_word() -> None:
    raw = _base(other_names=[{"word": "옛것", "of": "용어사전단어", "relation": "former"}])
    with pytest.raises(ValueError, match="not listed"):
        parse_seeds(raw)
    # A word from prompts/terms.yaml counts as listed.
    # prompts/terms.yaml에 있는 단어도 목록 단어로 친다.
    assert (
        parse_seeds(raw, known_words=frozenset({"용어사전단어"})).other_names[0].of
        == "용어사전단어"
    )


def test_missing_file_means_no_seeds(tmp_path: Path) -> None:
    assert load_seeds(tmp_path / "seeds.yaml") is None


def test_errors_name_series_positions_not_file_paths(tmp_path: Path) -> None:
    path = tmp_path / "seeds.yaml"
    raw = _base(
        series=[
            {"name": "규칙", "history": True, "files": ["비밀폴더/실제파일.pdf"]},
            {"name": "안내", "history": False, "files": ["비밀폴더/실제파일.pdf"]},
        ]
    )
    path.write_text(yaml.safe_dump(raw, allow_unicode=True), encoding="utf-8")
    with pytest.raises(ValueError) as caught:
        load_seeds(path)
    message = str(caught.value)
    assert "seeds.yaml" in message and "file #1" in message
    assert "실제파일" not in message
