"""Questions only a web search can answer (eval H-04, U6 2026-12-18).

웹 검색으로만 답할 수 있는 질문 (평가 H-04, U6 2026-12-18).
"""

from __future__ import annotations

import pytest

from api.app.rag.needs_web import needs_web

THIS_YEAR = 2026


@pytest.mark.parametrize(
    "question",
    [
        "다정 자료 말고 일반 지식으로, 2026년 노벨 문학상 수상자가 누구야? 출처도 알려줘.",
        "올해 노벨상 받은 사람 출처 링크 줘",
        "보이차 관련 최신 뉴스 있어?",
        "2027년 차 박람회 언제야?",
        "녹차 카페인 연구 기사 찾아줘",
    ],
)
def test_source_news_and_this_year_need_the_web(question: str) -> None:
    assert needs_web(question, THIS_YEAR)


@pytest.mark.parametrize(
    "question",
    [
        "녹차 온도 몇 도가 좋아?",
        "요즘 마시기 좋은 차 있어?",
        "최근에 산 우롱차 보관법",
        "2015년에 보이차가 유행했어?",
        "철관음 맛이 어때?",
    ],
)
def test_general_questions_do_not(question: str) -> None:
    assert not needs_web(question, THIS_YEAR)


def test_a_year_in_a_club_question_is_club_business() -> None:
    # "다정 2027년 회비" is not news; the general answer says club facts are unknown.
    # "다정 2027년 회비"는 소식이 아니다. 일반 답이 동아리 사실은 모른다고 한다.
    assert not needs_web("다정 2027년 회비 얼마야?", THIS_YEAR)
    assert needs_web("동아리 말고, 2026년 노벨상 출처 알려줘", THIS_YEAR)
