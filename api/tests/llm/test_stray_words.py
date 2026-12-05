"""Foreign words the local model slips into Korean answers, and the repair check.

로컬 모델이 한국어 답에 섞는 외국어 단어와 수리 결과 검사.
"""

from __future__ import annotations

import pytest

from api.app.llm.stray_words import accept_repair, repair_prompt, stray_words


@pytest.mark.parametrize(
    ("answer", "allowed", "expected"),
    [
        # Live, 2026-12-05: Chinese words glued to Korean ones.
        # 2026-12-05 실제 답: 한국어에 붙은 중국어 단어.
        ("커피冲泡 시 숙지합니다.", "자료: 커피 우림법", ["커피冲泡"]),
        ("동아리房内에 부착", "자료: 동아리방", ["동아리房内에"]),
        ("가입 시一次性으로 납부", "자료: 회비", ["시一次性으로"]),
        # Live, 2026-12-05: "우롱" written half in Latin letters.
        # 2026-12-05 실제 답: "우롱"을 반쯤 로마자로 씀.
        ("대만 오olong 을 우려보려", "자료: 우롱차", ["오olong"]),
        # "olong" is not the word "oolong", even though it is inside it.
        # "olong"은 "oolong" 안에 들어 있어도 같은 단어가 아니다.
        ("대만 olong 차", "자료: Oolong tea", ["olong"]),
        ("冲泡 하고 또 冲泡", "", ["冲泡"]),
    ],
)
def test_finds_words_the_prompt_never_used(answer: str, allowed: str, expected: list[str]) -> None:
    assert stray_words(answer, allowed) == expected


@pytest.mark.parametrize(
    ("answer", "allowed"),
    [
        # Hanja the sources or the persona use are fine: 다정(茶情).
        # 자료나 페르소나가 쓰는 한자는 괜찮다: 다정(茶情).
        ("다정(茶情)은 차 동아리입니다.", "너는 다정(茶情)이다."),
        ("teams에 올리세요.", "자료: Teams 채널"),
        # Two-letter abbreviations and units are never flagged.
        # 두 글자 약어·단위는 잡지 않는다.
        ("MT 장소는 가평, 물 500ml.", ""),
        ("80°C로 우립니다 [1].", ""),
    ],
)
def test_leaves_allowed_words_alone(answer: str, allowed: str) -> None:
    assert stray_words(answer, allowed) == []


def test_repair_prompt_names_each_word_and_carries_the_answer() -> None:
    prompt = repair_prompt("커피冲泡 시 [1]", ["커피冲泡"])
    assert "커피冲泡" in prompt
    assert prompt.endswith("커피冲泡 시 [1]")


_ORIGINAL = "커피冲泡 시 벽면 안내를 따릅니다 [1]. 동아리房内에 있습니다 [2]."


def test_accepts_a_repair_that_keeps_markers_and_removes_words() -> None:
    repaired = "커피를 우릴 때 벽면 안내를 따릅니다 [1]. 동아리방 안에 있습니다 [2]."
    assert accept_repair(_ORIGINAL, repaired, "") == repaired


@pytest.mark.parametrize(
    "repaired",
    [
        # A source marker went missing.
        # 출처 표시가 사라졌다.
        "커피를 우릴 때 벽면 안내를 따릅니다. 동아리방 안에 있습니다 [2].",
        # The model rewrote far more than the words.
        # 단어보다 훨씬 많이 고쳐 썼다.
        "커피 [1] [2]",
        # Nothing got better.
        # 나아진 것이 없다.
        _ORIGINAL,
        "",
    ],
)
def test_keeps_the_original_when_the_repair_is_worse(repaired: str) -> None:
    assert accept_repair(_ORIGINAL, repaired, "") == _ORIGINAL
