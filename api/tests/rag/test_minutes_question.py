"""Which questions name the meeting minutes (eval D-03, 2026-12-18).

어떤 질문이 회의록을 가리키는지 (평가 D-03, 2026-12-18).
"""

from __future__ import annotations

import pytest

from api.app.rag.minutes_question import asks_for_minutes


@pytest.mark.parametrize(
    "question",
    ["회의록에서 예산 관련해서 결정한 내용 있어?", "지난 회의 기록 보여줘", "회의록 목록"],
)
def test_questions_naming_the_minutes(question: str) -> None:
    assert asks_for_minutes(question)


@pytest.mark.parametrize(
    "question",
    ["회의는 보통 언제 해?", "예산안 짜는 법 알려줘", "정기 회의에서 뭐 정해?"],
)
def test_other_questions(question: str) -> None:
    assert not asks_for_minutes(question)
