"""Suggestion list: gap merging, note matching, dedupe and the cap.

제안 목록: 빈칸 묶기, 노트 붙이기, 중복 거르기, 상한.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from api.app.core.config import settings
from api.app.suggestions import pipeline
from api.app.suggestions.collect import Turn
from api.app.suggestions.extract import Fact
from api.app.suggestions.pipeline import NoteMatch, Suggestion, build_suggestions, group_gaps
from api.tests.conftest import ApiHarness


def _turn(kind: str, question: str) -> Turn:
    return Turn(kind, question, "답", uuid.uuid4(), uuid.uuid4())  # type: ignore[arg-type]


# Two-dimensional fake vectors: questions about 회비 point one way, 온도 the other.
# 2차원 가짜 벡터: 회비 질문은 한쪽, 온도 질문은 다른 쪽을 가리킨다.
def _encode(text: str) -> list[float]:
    return [1.0, 0.0] if "회비" in text else [0.0, 1.0]


def test_gaps_merge_same_meaning_and_skip_plain_staff_chat() -> None:
    gaps = group_gaps(
        [
            _turn("no_evidence", "회비 얼마예요?"),
            _turn("feedback", "회비 언제 내요?"),
            _turn("no_evidence", "물 온도는?"),
            _turn("staff_chat", "회비 공지"),
        ],
        _encode,
    )
    assert [(g.text, g.count) for g in gaps] == [("회비 얼마예요?", 2), ("물 온도는?", 1)]


async def test_build_orders_gaps_then_facts_with_targets_dedupe_and_cap(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness
    turns = [
        _turn("staff_chat", "회비 3만원 됐어요"),
        _turn("staff_chat", "회비 3만원 됐어요 (다시)"),
        _turn("no_evidence", "물 온도는?"),
    ]

    async def fake_collect(session: object, **_: object) -> list[Turn]:
        return turns

    monkeypatch.setattr(pipeline, "collect_turns", fake_collect)
    note = NoteMatch("doc-1", "회비", 0.8)
    rejected = Suggestion("fact", "이미 거절한 사실", "staff_chat").text_hash

    def fake_extract(turn: Turn, names: set[str]) -> list[Fact]:
        return [Fact("회비는 3만원이다", "회비"), Fact("이미 거절한 사실", "x")]

    async with factory() as session:
        found = await build_suggestions(
            session,
            since=datetime.now(UTC) - timedelta(days=7),
            consent_version=None,
            encode=_encode,
            match=lambda dense: note if dense == [1.0, 0.0] else None,
            extract=fake_extract,
            known_hashes=frozenset({rejected}),
        )

    assert [(s.kind, s.text) for s in found] == [
        ("gap", "물 온도는?"),
        ("fact", "회비는 3만원이다"),
    ]
    assert found[1].target == note


async def test_cap_limits_one_run(api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch) -> None:
    _, factory, _ = api_harness
    monkeypatch.setattr(settings, "suggestions_max_per_run", 2)

    async def fake_collect(session: object, **_: object) -> list[Turn]:
        return [_turn("staff_chat", "q")]

    monkeypatch.setattr(pipeline, "collect_turns", fake_collect)
    async with factory() as session:
        found = await build_suggestions(
            session,
            since=datetime.now(UTC),
            consent_version=None,
            encode=_encode,
            match=lambda dense: None,
            extract=lambda turn, names: [Fact(f"사실 {i}", "") for i in range(5)],
        )
    assert len(found) == 2
