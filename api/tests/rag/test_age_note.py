"""Old and undated raw material is labelled for the answer model (2026-12-09).

오래됐거나 시기를 모르는 원자료는 답변 모델에 표시한다 (2026-12-09).
A 2017 speech's Tuesday seminars and 대동제 booth were told as current.
2017 발표문의 화요일 세미나·대동제 부스를 지금 일처럼 말했다.
"""

from __future__ import annotations

from typing import Any

from api.app.llm.anthropic_client import ANSWER_RULES
from api.app.rag.answer import age_note, build_context


def _candidate(**payload: Any) -> dict[str, Any]:
    base = {"context_header": "[문서]", "text": "본문", "curated": False, "semester": None}
    return {"payload": {**base, **payload}}


def test_old_raw_material_is_labelled_with_its_year() -> None:
    assert (age_note({"semester": "2017"}, year=2026) or "").startswith("옛 자료: 2017년")
    assert (age_note({"semester": "2024-2"}, year=2026) or "").startswith("옛 자료: 2024년")


def test_recent_raw_material_is_not_labelled() -> None:
    assert age_note({"semester": "2026-1"}, year=2026) is None
    assert age_note({"semester": "2025-2"}, year=2026) is None


def test_undated_raw_material_is_marked_unknown() -> None:
    assert (age_note({"semester": None}, year=2026) or "").startswith("작성 시기 미상")
    assert (age_note({"semester": "미상"}, year=2026) or "").startswith("작성 시기 미상")


def test_curated_notes_are_never_labelled() -> None:
    assert age_note({"curated": True, "semester": "2017"}, year=2026) is None
    assert age_note({"curated": True, "semester": None}, year=2026) is None


def test_context_carries_the_label_and_the_rule_explains_it() -> None:
    context = build_context([_candidate(semester="2017")], year=2026)
    assert "옛 자료: 2017년" in context
    assert '"옛 자료"·"작성 시기 미상" 표시' in ANSWER_RULES
    assert "지금 사실로\n   소개하지 않는다" in ANSWER_RULES
