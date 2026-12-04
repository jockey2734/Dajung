"""Question → extra search words and term notes. Made-up words only.

질문 → 추가 검색어·용어 메모. 지어낸 단어만 사용.
"""

from __future__ import annotations

import pytest

from api.app.ingest.terms import parse_terms
from api.app.kg.expand import Expansion, OtherNameLink, expand

_TERMS = parse_terms(
    {
        "unify": {"예시공간": ["예공"]},
        "protect": ["예공미인"],
        "keep": ["가상부", "예시단"],
    }
)
_OLD = OtherNameLink("옛가상부", "가상부", "former", start="2098-1", end="2098-2")
_PARALLEL = OtherNameLink("예시단", "가상부", "parallel", note="예시단과 가상부는 같이 쓰인다.")
_OLD_TEAM = OtherNameLink("옛예시단", "예시단", "former")
_LINKS = [_OLD, _PARALLEL, _OLD_TEAM]


def _expand(question: str, max_terms: int = 6) -> Expansion:
    return expand(question, _TERMS, _LINKS, max_terms)


def test_alias_adds_its_standard_term_without_a_note() -> None:
    assert _expand("예공 열쇠 어디 있어?") == Expansion(("예시공간",), ())


def test_alias_inside_a_protected_word_adds_nothing() -> None:
    assert _expand("예공미인 시음 후기") == Expansion()


def test_old_name_adds_the_current_name_and_its_note() -> None:
    # 가상부 inside 옛가상부 is not "already in the question".
    # 옛가상부 안의 가상부는 "질문에 이미 있는 단어"가 아니다.
    assert _expand("옛가상부 회의록") == Expansion(
        ("가상부",), ("옛가상부: 가상부의 옛 이름 (2098-1~2098-2)",)
    )


def test_current_name_adds_every_other_name_one_step_only() -> None:
    out = _expand("가상부 회의록")
    assert out.terms == ("옛가상부", "예시단")
    assert out.notes == (_OLD.describe(), "예시단과 가상부는 같이 쓰인다.")
    # 옛예시단 is two steps away (가상부 → 예시단 → 옛예시단).
    # 옛예시단은 두 단계 떨어져 있다 (가상부 → 예시단 → 옛예시단).
    assert "옛예시단" not in out.terms


def test_one_step_from_the_other_side_too() -> None:
    assert _expand("옛예시단 자료").terms == ("예시단",)


def test_words_already_in_the_question_are_not_added_but_keep_their_note() -> None:
    out = _expand("가상부와 예시단 차이")
    assert out.terms == ("옛가상부", "옛예시단")
    assert out.notes == (_OLD.describe(), _PARALLEL.describe(), _OLD_TEAM.describe())


def test_cap_applies_to_words_and_notes() -> None:
    assert _expand("가상부 회의록", max_terms=1) == Expansion(("옛가상부",), (_OLD.describe(),))


def test_an_alias_used_as_an_other_name_still_matches() -> None:
    links = [OtherNameLink("예공", "가상부", "parallel")]
    out = expand("예공 열쇠", _TERMS, links, 6)
    assert out.terms == ("예시공간", "가상부")


@pytest.mark.parametrize(
    ("link", "sentence"),
    [
        (OtherNameLink("가", "나", "former"), "가: 나의 옛 이름"),
        (OtherNameLink("가", "나", "former", start="2098-1"), "가: 나의 옛 이름 (2098-1부터)"),
        (OtherNameLink("가", "나", "former", end="2098-2"), "가: 나의 옛 이름 (2098-2까지)"),
        (
            OtherNameLink("가", "나", "parallel", start="2098-1", end="2098-2"),
            "가 · 나: 함께 쓰이는 이름 (2098-1~2098-2)",
        ),
        (OtherNameLink("가", "나", "former", note="메모 그대로."), "메모 그대로."),
    ],
)
def test_note_wins_otherwise_relation_and_period(link: OtherNameLink, sentence: str) -> None:
    assert link.describe() == sentence


def test_link_from_a_graph_row() -> None:
    row = OtherNameLink.from_row("옛가상부", "가상부", {"relation": "former", "from": "2098-1"})
    assert row == OtherNameLink("옛가상부", "가상부", "former", start="2098-1")


def test_search_query_appends_words_and_is_none_without_them() -> None:
    assert Expansion(("가상부", "옛가상부"), ()).search_query("질문") == (
        "질문\n관련 용어: 가상부, 옛가상부"
    )
    assert Expansion().search_query("질문") is None


def test_block_lists_notes_and_ends_with_the_no_rewrite_rule() -> None:
    assert Expansion((), ("메모 하나",)).block() == (
        "## 용어 메모\n- 메모 하나\n문서에 적힌 이름을 다른 이름으로 바꿔 쓰지 않는다."
    )
    assert Expansion(("가상부",), ()).block() is None
