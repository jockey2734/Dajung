"""Today date and present-officer answer reminders (운하 2026-12-20).

오늘 날짜와 지금 직책 질문 답 지침 (운하 2026-12-20).
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from api.app.core.clock import KST
from api.app.rag.answer import (
    BRIEF_REMINDER,
    CURRENT_OFFICER_REMINDER,
    DETAIL_REMINDER,
    answer_reminder,
    asks_current_officer,
    today_line,
)


def test_today_line_uses_kst_date_and_semester() -> None:
    assert today_line(datetime(2026, 12, 20, 3, 0, tzinfo=UTC)) == (
        "오늘: 2026-12-20 (2026-2학기). '지금'·'현재'는 이 날짜 기준이다."
    )


def test_today_line_converts_to_kst_and_handles_semester_boundary() -> None:
    # 2026-12-19 16:30 UTC is 2026-12-20 01:30 KST.
    # 2026-12-19 16:30 UTC는 2026-12-20 01:30 KST다.
    assert today_line(datetime(2026, 12, 19, 16, 30, tzinfo=UTC)).startswith("오늘: 2026-12-20 ")
    assert "(2025-2학기)" in today_line(datetime(2026, 2, 15, 12, 0, tzinfo=KST))
    assert "(2026-1학기)" in today_line(datetime(2026, 3, 1, 0, 0, tzinfo=KST))


@pytest.mark.parametrize(
    "question",
    [
        "총무 누구야?",
        "지금 회장 누구야?",
        "집행부 누구누구야?",
        "회장 맡고 있는 사람 이름 알려줘",
        "총무 맡은 사람이 누구야?",
        "현재 회계 담당자 누구야?",
        "누가 총무야?",
        "누가 회장 맡고 있어?",
    ],
)
def test_asks_current_officer_matches_role_and_person_questions(question: str) -> None:
    assert asks_current_officer(question)


@pytest.mark.parametrize(
    "question",
    [
        "총무는 무슨 일 해?",
        "회장 업무가 뭐야?",
        "2024년 총무 누구였어?",
        "24-1 회장 이름 알려줘",
        "집행부 회의는 언제 해?",
        "누가 회비를 내?",
        "총무 업무 이름만 알려줘",
        "MT 장소는 운영진 누가 정해?",
        "총무가 누구한테 돈 보내?",
        "회비 영수증은 총무 누구에게 줘?",
        "운영진은 누구랑 회의해?",
        "회비는 누가 걷어?",
    ],
)
def test_asks_current_officer_skips_non_person_or_dated_questions(question: str) -> None:
    assert not asks_current_officer(question)


def test_current_officer_question_uses_brief_and_role_instruction() -> None:
    reminder = answer_reminder("지금 총무 누구야?")

    assert reminder.startswith(BRIEF_REMINDER)
    assert DETAIL_REMINDER not in reminder
    assert CURRENT_OFFICER_REMINDER in reminder
    assert "시기 지침" not in reminder


def test_dated_officer_question_keeps_the_period_reminder_only() -> None:
    reminder = answer_reminder("2024년 총무 누구였어?")

    assert reminder.startswith(DETAIL_REMINDER)
    assert "시기 지침" in reminder
    assert CURRENT_OFFICER_REMINDER not in reminder


def test_role_work_question_gets_no_role_instruction() -> None:
    reminder = answer_reminder("총무는 무슨 일 해?")

    assert reminder.startswith(DETAIL_REMINDER)
    assert CURRENT_OFFICER_REMINDER not in reminder
