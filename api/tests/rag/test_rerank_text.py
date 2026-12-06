"""Request phrases are stripped from the text the reranker scores.

리랭커가 점수를 매기는 문장에서 요청 문구를 뗀다.
"""

from __future__ import annotations

import pytest

from api.app.rag.rerank_text import strip_request_phrase


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        # Measured live: "회비 관련 자료 알려줘" 0.174 as asked, 0.671 as "회비".
        # 실측: "회비 관련 자료 알려줘" 그대로 0.174, "회비"로 0.671.
        ("회비 관련 자료 알려줘", "회비"),
        ("회칙에 대해 알려줘", "회칙"),
        ("회비에 대한 자료 좀 알려주세요", "회비"),
        ("동비 관련된 내용 알려 줘.", "동비"),
        ("회비 관련 자료 있어?", "회비"),
        ("MT 장소 알려줘?", "MT 장소"),
        ("재등록 서류 찾아줘", "재등록 서류"),
        ("차동연 정보 보여줘", "차동연"),
    ],
)
def test_strips_trailing_request_phrases(question: str, expected: str) -> None:
    assert strip_request_phrase(question) == expected


@pytest.mark.parametrize(
    "question",
    [
        "동방 청소 당번은 어떻게 정해?",
        "회장 선출은 어떻게 해?",
        "대한민국 차 문화",
        # Nothing left after stripping: keep the question as asked.
        # 떼고 나면 남는 게 없으면 묻는 그대로 둔다.
        "알려줘",
        "관련 자료 알려줘",
    ],
)
def test_leaves_other_questions_alone(question: str) -> None:
    assert strip_request_phrase(question) == question


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        # Live 2026-12-07: "총무가 할 일 뭐가 있어?" 0.108 as asked, 0.610 stripped;
        # "세미나 주제 뭐가 있어?" 0.290 -> 0.761.
        # 2026-12-07 실측: "총무가 할 일 뭐가 있어?" 그대로 0.108, 떼면 0.610.
        # "세미나 주제 뭐가 있어?" 0.290 -> 0.761.
        ("총무가 할 일 뭐가 있어?", "총무가 할 일"),
        ("세미나 주제 뭐가 있어?", "세미나 주제"),
        ("다구는 뭐뭐 있어?", "다구"),
        ("동아리 행사 어떤 게 있어?", "동아리 행사"),
        ("녹차 종류 뭐 있나요", "녹차 종류"),
        ("MT 자료 뭐 있어?", "MT 자료"),
    ],
)
def test_strips_a_trailing_what_is_there(question: str, expected: str) -> None:
    assert strip_request_phrase(question) == expected


@pytest.mark.parametrize("question", ["보이 뭐가 있어?", "뭐가 있어?", "재미있어?"])
def test_a_noun_ending_like_a_particle_keeps_its_syllable(question: str) -> None:
    # Only 은/는 are dropped before 뭐: "보이" (보이차) must not lose its 이.
    # 뭐 앞에서는 은/는만 뗀다: "보이"(보이차)의 이가 떨어지면 안 된다.
    assert strip_request_phrase(question) in (question, "보이")
