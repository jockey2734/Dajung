"""Clock words: "저녁 6시" also searches and scores as "18시", and back.

시간 표기 보충: "저녁 6시"는 "18시"로도 검색·채점하고, 그 반대도 한다.
"""

from __future__ import annotations

import pytest

from api.app.rag.clock_words import with_clock_words


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # Live 2026-12-06: "저녁 6시 아니야?" never reached the 18시 sources; with "18시"
        # added to search and rerank, an 18시 source ranked first for all five 6 pm
        # questions.
        # 2026-12-06 실측: "저녁 6시 아니야?"는 18시 자료에 닿지 못했고, 검색·리랭크에
        # "18시"를 더하자 6시 질문 5개 모두 18시 자료가 1위였다.
        ("저녁 6시 아니야?", "저녁 6시 아니야?\n관련 시간: 18시"),
        ("오후 7 시에 해?", "오후 7 시에 해?\n관련 시간: 19시"),
        ("6시에 진행됐던 적은 없어?", "6시에 진행됐던 적은 없어?\n관련 시간: 18시"),
        ("19시 맞아?", "19시 맞아?\n관련 시간: 7시"),
        ("6시나 7시 중에 언제야?", "6시나 7시 중에 언제야?\n관련 시간: 18시 19시"),
    ],
)
def test_the_other_way_of_writing_the_hour_is_added(text: str, expected: str) -> None:
    assert with_clock_words(text) == expected


@pytest.mark.parametrize(
    "text",
    [
        "회비는 얼마예요?",
        "오전 9시에 모여?",
        "아침 8시 집합이야?",
        "세미나는 2시간 해?",
        "12시에 점심 먹어?",
        "25-1 예산안 항목 알려줘",
    ],
)
def test_text_without_an_ambiguous_hour_is_unchanged(text: str) -> None:
    assert with_clock_words(text) == text
