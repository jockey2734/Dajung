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


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        # Measured live 2026-12-17: 0.157 as asked (under the 0.2 cut), 0.806 without.
        # 2026-12-17 실측: 그대로 0.157(컷 0.2 아래), 떼면 0.806.
        ("백차가 뭔지 두 줄로만 설명해줘.", "백차가 뭔지"),
        # 0.378 as asked, 0.726 without. / 그대로 0.378, 떼면 0.726.
        ("우롱차가 뭐야? 간단히 설명해줘.", "우롱차가 뭐야?"),
        ("핸드드립 순서를 세 줄로 요약해줘.", "핸드드립 순서를"),
        # A comparison keeps its verb: stripping it dropped the 전홍 note from the top 8.
        # 비교는 동사를 남긴다: 떼면 전홍 노트가 상위 8개 밖으로 밀렸다.
        ("정산소종·금준미·전홍을 각각 한 줄로만 비교해줘.", "정산소종·금준미·전홍을 비교해줘."),
        ("회칙 개정 이력 표로 정리해 주세요", "회칙 개정 이력"),
    ],
)
def test_strips_a_closing_form_instruction(question: str, expected: str) -> None:
    assert strip_request_phrase(question) == expected


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        # Measured live 2026-12-17: 0.464 as asked, 0.709 without the greeting.
        # 2026-12-17 실측: 그대로 0.464, 인사를 떼면 0.709.
        ("안녕하세요! 서호용정은 몇 도 물로 우려요?", "서호용정은 몇 도 물로 우려요?"),
        ("다정아 반가워~ 보이차는 어떻게 보관해?", "보이차는 어떻게 보관해?"),
        ("반가워요 회칙에 대해 알려줘", "회칙"),
    ],
)
def test_strips_an_opening_greeting(question: str, expected: str) -> None:
    assert strip_request_phrase(question) == expected


@pytest.mark.parametrize(
    "question",
    [
        # The club name stays; only the vocative "다정아" is a greeting.
        # 동아리 이름은 남는다. 부르는 말 "다정아"만 인사다.
        "다정은 2019년에 만들어졌다던데 맞아?",
        "다정이 뭐야?",
        # A greeting-like word inside another word stays.
        # 다른 낱말 속의 인사 비슷한 글자는 남긴다.
        "하이볼 만드는 법",
        # No form word: the verb is part of the question.
        # 형식 단어가 없으면 동사도 질문의 일부다.
        "정산소종과 금준미 비교해줘",
        # Nothing left after stripping: keep as asked.
        # 떼면 남는 게 없으면 그대로 둔다.
        "안녕하세요!",
        "간단히 설명해줘",
    ],
)
def test_keeps_names_words_and_bare_requests(question: str) -> None:
    assert strip_request_phrase(question) == question
