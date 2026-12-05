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
