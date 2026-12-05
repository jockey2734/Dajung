"""The persona's answer-depth rule: a short question still gets a full answer.

페르소나의 응답 깊이 규칙: 질문이 짧아도 자료가 넉넉하면 충분히 답한다.
"""

from __future__ import annotations

from api.app.llm.anthropic_client import load_tone_prompt


def test_a_short_question_is_not_told_to_get_a_short_answer() -> None:
    # Live, 2026-12-06: "다정은 어떤 동아리예요?" got 549 characters, and the same
    # question asking for detail got 1065 — the old rule read a short question as
    # thin context and answered briefly.
    # 2026-12-06 실측: "다정은 어떤 동아리예요?"는 549자, 자세히를 붙인 같은 질문은
    # 1065자 — 예전 규칙이 짧은 질문을 얇은 맥락으로 읽고 짧게 답했다.
    tone = load_tone_prompt()
    assert "얇으면 핵심부터 짧게" not in tone
    assert "질문이 짧아도" in tone


def test_a_longer_answer_keeps_a_source_marker_on_each_listed_item() -> None:
    # Longer answers turn into lists; every item still needs its [번호] (answer rule 3).
    # 길어진 답은 목록이 되고, 항목마다 [번호]가 필요하다 (답변 규칙 3).
    tone = load_tone_prompt()
    assert "항목마다" in tone
    assert "[번호]" in tone


def test_little_material_is_not_padded() -> None:
    tone = load_tone_prompt()
    assert "늘려 쓰지 않는다" in tone
