"""Authority phrases the sources never named (eval U6 2026-12-18: A-01, B-03, F-05).

자료가 말한 적 없는 근거 구절 (평가 U6 2026-12-18: A-01, B-03, F-05).
The answers below are shaped like the eval's, with made-up content.
아래 답은 평가 답의 모양만 따왔고 내용은 지어낸 것이다.
"""

from __future__ import annotations

import pytest

from api.app.llm.invented_basis import drop_invented_basis

MATERIAL = "[1] 개완_우리는_법.md\n동방미인은 85~90℃, 첫 탕 15~20초.\n질문: 개완 우롱차"


@pytest.mark.parametrize(
    ("answer", "expected"),
    [
        # "… 상": the phrase and its particle go.
        # "… 상": 구절과 조사를 뺀다.
        (
            "동아리 규약상 동방미인은 85~90℃입니다 [1].",
            "동방미인은 85~90℃입니다 [1].",
        ),
        (
            "다정 동아리 규약상 봄에만 엽니다 [1].",
            "봄에만 엽니다 [1].",
        ),
        (
            "운영진 권장 기준에 따르면, 첫 탕은 15~20초입니다 [1].",
            "첫 탕은 15~20초입니다 [1].",
        ),
        # "… 과/와": the phrase and the joining word go.
        # "… 과/와": 구절과 잇는 말을 뺀다.
        (
            "동아리 규약과 제공된 자료에 근거해 정리합니다.",
            "제공된 자료에 근거해 정리합니다.",
        ),
        # Anything else would leave a broken sentence: that sentence goes.
        # 그 밖에는 문장이 깨지므로 그 문장을 뺀다.
        (
            "온도가 다릅니다. 동아리 운영진의 권장 기준인 저온 우림법을 씁니다. "
            "첫 탕은 15~20초입니다 [1].",
            "온도가 다릅니다. 첫 탕은 15~20초입니다 [1].",
        ),
    ],
)
def test_unsupported_authority_goes(answer: str, expected: str) -> None:
    cleaned, dropped = drop_invented_basis(answer, MATERIAL)
    assert cleaned == expected
    assert dropped == 1


def test_authority_the_material_names_stays() -> None:
    # A bylaw among the sources: "회칙상" is grounded.
    # 회칙이 자료에 있으면 "회칙상"은 근거가 있다.
    material = "[1] 다정 회칙.pdf\n제5조 회비는 한 학기 30,000원"
    answer = "회칙상 회비는 한 학기 30,000원입니다 [1]."
    assert drop_invented_basis(answer, material) == (answer, 0)


def test_spaces_and_the_possessive_do_not_matter() -> None:
    material = "운영진 권장 기준: 첫 탕 15초"
    answer = "운영진의 권장기준에 따라 첫 탕은 15초입니다."
    assert drop_invented_basis(answer, material) == (answer, 0)


def test_a_line_left_empty_goes_and_other_lines_stay() -> None:
    answer = "## 우리는 법\n- 동아리 방침을 따릅니다.\n- 첫 탕은 15~20초 [1]"
    cleaned, dropped = drop_invented_basis(answer, MATERIAL)
    assert cleaned == "## 우리는 법\n- 첫 탕은 15~20초 [1]"
    assert dropped == 1


def test_an_answer_without_authority_is_untouched() -> None:
    answer = "동방미인은 85~90℃입니다 [1].\n\n업계 관행으로는 6~8탕 [1]."
    assert drop_invented_basis(answer, MATERIAL) == (answer, 0)
