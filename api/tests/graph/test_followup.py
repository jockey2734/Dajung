"""Follow-up questions search again with the question they follow.

후속 질문은 앞 질문과 함께 다시 검색한다.
"""

from __future__ import annotations

import pytest

from api.app.core.config import settings
from api.app.graph.followup import followup_search_text, looks_like_followup


def _turns(*questions: str) -> list[dict[str, str]]:
    history: list[dict[str, str]] = []
    for question in questions:
        history.append({"role": "user", "content": question})
        history.append({"role": "assistant", "content": "답변 [1]"})
    return history


@pytest.fixture(autouse=True)
def _short_line(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "followup_max_chars", 20)


@pytest.mark.parametrize(
    "question",
    [
        # Live, 2026-12-06: searched alone this scored 0.006; with the question before it, 0.986.
        # 2026-12-06 실측: 혼자 검색하면 0.006, 앞 질문과 함께면 0.986.
        "더 자세히 길게 설명해봐",
        "언제까지 내야 해?",
        "그럼 25-1 예산안에서 다과비랑 간식비는 각각 얼마였어?",
        "아까 말한 동아리방 청소 순서를 처음부터 다시 정리해 줄래?",
        "동아리방 규칙 중에 청소 부분만 좀 더 자세하게 알려 줄 수 있어?",
        # Eval F-01 (2026-12-18): a pick from the last answer's list.
        # 평가 F-01 (2026-12-18): 앞 답의 목록에서 고르는 말.
        "그중 첫 번째 차는 우림 온도가 몇 도야?",
        "두 번째로 말한 원두는 어디서 살 수 있어?",
        "마지막 거는 어떻게 보관해야 하는지 알려줘",
    ],
)
def test_short_or_referring_messages_look_like_follow_ups(question: str) -> None:
    assert looks_like_followup(question)


@pytest.mark.parametrize(
    "question",
    [
        # A new topic in the same chat must not drag the old question into its search.
        # 같은 대화의 새 주제는 앞 질문을 검색에 끌고 오면 안 된다.
        "에스프레소 그라인더 청소는 얼마나 자주 해요?",
        "이전에 작성됐던 예산안 파일들 뭐가뭐가 있어",
        # An ordinal inside a new question is not a pick from the last answer.
        # 새 질문 안의 서수는 앞 답에서 고르는 말이 아니다.
        "세미나에서 두 번째로 마시는 차는 보통 어떻게 골라?",
    ],
)
def test_long_standalone_questions_are_not_follow_ups(question: str) -> None:
    assert not looks_like_followup(question)


def test_follow_up_searches_with_the_previous_question() -> None:
    text = followup_search_text("더 자세히 길게 설명해봐", _turns("다정은 어떤 동아리예요?"))
    assert text == "다정은 어떤 동아리예요? 더 자세히 길게 설명해봐"


def test_a_chain_of_follow_ups_reaches_back_to_the_real_question() -> None:
    history = _turns("다정은 어떤 동아리예요?", "더 자세히")
    assert followup_search_text("더 길게", history) == "다정은 어떤 동아리예요? 더 길게"


def test_a_short_earlier_question_still_counts_as_the_real_question() -> None:
    history = _turns("녹차는 몇 도 물에 우려요?", "회비는 얼마예요?")
    assert followup_search_text("더 자세히", history) == "회비는 얼마예요? 더 자세히"


def test_only_follow_ups_before_it_uses_the_latest_one() -> None:
    assert followup_search_text("더 길게", _turns("더 자세히")) == "더 자세히 더 길게"


def test_no_earlier_question_means_no_follow_up_search() -> None:
    assert followup_search_text("더 자세히 길게 설명해봐", []) is None
    assert followup_search_text("더 자세히", [{"role": "assistant", "content": "x"}]) is None


def test_a_standalone_question_gets_no_follow_up_search() -> None:
    history = _turns("녹차는 몇 도 물에 우려요?")
    assert followup_search_text("에스프레소 그라인더 청소는 얼마나 자주 해요?", history) is None
