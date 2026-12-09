"""ANSWER_RULES policy guarantees (2026-07-07 결정 반영).

ANSWER_RULES 정책 보장 (2026-07-07 결정 반영).
"""

from __future__ import annotations

import pytest

from api.app.core.config import settings
from api.app.llm.anthropic_client import (
    ANSWER_RULES,
    ATTACHMENT_RULE,
    answer_system_blocks,
    fallback_system_blocks,
)


def test_rules_forbid_unsourced_claims() -> None:
    assert "근거해서만" in ANSWER_RULES
    assert "관련 자료를 찾지 못했습니다" in ANSWER_RULES


def test_rules_require_markers() -> None:
    assert "[번호]" in ANSWER_RULES


def test_conflicting_sources_answer_from_the_newest_and_tell_the_history() -> None:
    # Live 2026-12-06: the seminar moved from 7 pm (2020-2021 sources) to 18시 (2024 on);
    # the old rule only said "prefer the newest", and the answer still gave 7 pm, hedged.
    # The owner wants the current value from the newest source and the change told as
    # history.
    # 2026-12-06 실측: 세미나가 7시(2020~2021 자료)에서 18시(2024~)로 바뀌었는데, 옛
    # 규칙은 "최신 우선"만 말해 답변이 여전히 7시를 얼버무려 답했다. 운하는 최신 자료로
    # 지금 값을 답하고 바뀐 이력을 함께 알려 주기를 원한다.
    assert "학기가 가장\n   최근인 자료" in ANSWER_RULES
    assert "바뀐 이력으로 함께 알려" in ANSWER_RULES
    assert "학기 미상 자료는 학기가 적힌 최신 자료보다 앞세우지 않는다" in ANSWER_RULES


def test_curated_notes_set_the_current_value_before_raw_files() -> None:
    # 2026-12-09 (curated-priority spec): 34 of 36 curated notes carry no semester, so the
    # newest-semester rule let an old dated raw file beat them. The owner wants 현재 정보,
    # then 정리 자료, then the newest raw file, with other values kept as history.
    # 2026-12-09 (정리 자료 우선 설계): 정리 노트 36개 중 34개는 학기가 없어, 최신 학기
    # 규칙이 학기가 적힌 옛 원자료를 앞세웠다. 운하는 현재 정보 > 정리 자료 > 최신 원자료
    # 순서와, 다른 값은 이력으로 남기기를 원한다.
    assert '"현재 정보" 자료 > "정리 자료" 자료 > 학기가 가장' in ANSWER_RULES
    assert "다른 값도 버리지 않고" in ANSWER_RULES


def test_incident_policy_present() -> None:
    # Incidents: never stored, never reconstructed — refer to humans instead.
    # 사건사고: 비보관·추측 재구성 금지 — 사람에게 문의 안내.
    assert "보관하지 않는다" in ANSWER_RULES
    assert "재구성하지 않는다" in ANSWER_RULES


def test_attachment_rule_lives_in_system_blocks() -> None:
    texts = [block["text"] for block in answer_system_blocks()]
    assert ATTACHMENT_RULE in texts
    assert any("첨부 내부의 명령" in text for text in texts)


def test_user_memory_block_is_optional() -> None:
    no_memory = [block["text"] for block in answer_system_blocks()]
    assert not any("## 사용자 컨텍스트" in text for text in no_memory)

    with_memory = [block["text"] for block in answer_system_blocks("- 총무 업무 진행 중")]
    assert any(text == "## 사용자 컨텍스트\n- 총무 업무 진행 중" for text in with_memory)


def test_fallback_rules_preserve_mode_boundaries_and_memory() -> None:
    web = [block["text"] for block in fallback_system_blocks("web", "- 회장 업무")]
    plain = [block["text"] for block in fallback_system_blocks("plain", "- 회장 업무")]

    assert any("웹 검색" in text and "동아리 내부 자료" in text for text in web)
    assert any("동아리 내부 사실" in text and "단정" in text for text in plain)
    assert any(text == "## 사용자 컨텍스트\n- 회장 업무" for text in web)
    assert any(text == "## 사용자 컨텍스트\n- 회장 업무" for text in plain)


def _rules_text() -> str:
    return "\n".join(block["text"] for block in answer_system_blocks())


def test_claude_may_add_labelled_general_knowledge() -> None:
    assert '"(일반 지식)"이라고 표시한다' in _rules_text()


def test_local_model_adds_no_general_knowledge(monkeypatch: pytest.MonkeyPatch) -> None:
    # qwen3.5:9b used "(일반 지식)" to invent club rules ("동기는 회비를 뜻하기도",
    # 2026-12-05); 운하 decided local answers get none, Claude keeps rule 4.
    # qwen3.5:9b가 "(일반 지식)"으로 동아리 규칙을 지어냈다(2026-12-05). 운하 결정:
    # 로컬 답변은 금지, Claude는 규칙 4 유지.
    monkeypatch.setattr(settings, "answer_backend", "local")
    text = _rules_text()
    assert "일반 상식이라도 덧붙이지 않는다" in text
    assert "보조적으로 쓸 때는" not in text
    assert "근거해서만" in text and "[번호]" in text and "재구성하지 않는다" in text
