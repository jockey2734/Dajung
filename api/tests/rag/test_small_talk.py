"""Greetings and thanks skip the document search (2026-12-09).

인사·감사는 자료 검색을 건너뛴다 (2026-12-09).
"""

from __future__ import annotations

import pytest

from api.app.rag.small_talk import is_small_talk


@pytest.mark.parametrize(
    "text",
    [
        "안녕",
        "안녕하세요!",
        " 안녕~~ ",
        "고마워요ㅎㅎ",
        "감사합니다.",
        "Hi",
        "ㅇㅋ",
        "수고하셨습니다^^",
    ],
)
def test_bare_greetings_and_thanks_are_small_talk(text: str) -> None:
    assert is_small_talk(text)


@pytest.mark.parametrize(
    "text",
    [
        "안녕 회비 얼마야?",
        "안녕하세요 세미나 언제 해요",
        "고마워 근데 총무는 누구야",
        "회비",
        "정기 모임 요일",
    ],
)
def test_anything_more_is_a_real_question(text: str) -> None:
    assert not is_small_talk(text)
