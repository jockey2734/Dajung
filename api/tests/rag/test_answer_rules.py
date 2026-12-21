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


def test_asked_year_or_term_is_answered_only_from_that_year() -> None:
    # 52-question eval 2026-12-16 (C-07, regression R-02): asked for 2024 or 24-1, the
    # answer gave 2023 or 24-2 figures as if they were the asked year's.
    # 52문 평가 2026-12-16 (C-07, 회귀셋 R-02): 2024년·24-1을 물었는데 2023년·24-2
    # 수치를 물은 해의 값처럼 답했다.
    assert "그 연도·학기\n   자료로만 답한다" in ANSWER_RULES
    assert '"○○ 자료는 없습니다"' in ANSWER_RULES
    assert '두 자리 연도("27년")는 2027년을 뜻하고' in ANSWER_RULES
    assert "물은 연도·학기의 값처럼 쓰지 않는다" in ANSWER_RULES


def test_one_event_facts_are_not_moved_to_another() -> None:
    # Eval C-03 and regression R-03: a tea party's or an MT's place was given as the
    # 종강파티's or the homecoming's.
    # 평가 C-03·회귀셋 R-03: 티파티·MT의 장소를 종강파티·홈커밍의 장소로 답했다.
    assert "다른 행사의 답으로\n   옮기지 않는다" in ANSWER_RULES


def test_false_premise_is_corrected_without_additions() -> None:
    assert "사실과 다른 전제" in ANSWER_RULES
    assert "바로잡을 때도 자료에 없는\n   내용은 덧붙이지 않는다" in ANSWER_RULES


def test_no_health_or_safety_guarantee_even_when_a_source_says_so() -> None:
    # Regression R-06: a note's efficacy wording was copied as a health claim.
    # 회귀셋 R-06: 노트의 효능 표현을 건강 주장으로 그대로 옮겼다.
    assert "효능이나 안전을 장담하지\n   않는다" in ANSWER_RULES
    assert "자료에 그런 표현이 있어도 그대로 옮기지 않고" in ANSWER_RULES


def test_changeable_facts_rule_13_is_in_both_backends(monkeypatch: pytest.MonkeyPatch) -> None:
    from api.app.llm.anthropic_client import answer_rules

    expected = (
        "13. 사람·직책·연락처·장소처럼 바뀔 수 있는 사실은 자료의 시점(학기나 날짜)을 붙여 쓴다.\n"
        '   그 시점이 오늘과 다르면 "지금은 바뀌었을 수 있으니 집행부에 확인해 주세요"처럼 확인을\n'
        '   권하는 한 줄을 붙인다. "현재 정보" 자료에서 온 사실은 시점만 붙이고 이 줄은 붙이지'
        " 않는다."
    )
    assert expected in ANSWER_RULES
    monkeypatch.setattr(settings, "answer_backend", "local")
    assert expected in answer_rules()
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    assert expected in answer_rules()


def test_scope_rules_reach_the_local_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    # Live answers are local qwen; rule 4 is swapped there, the new rules must stay.
    # 라이브 답은 로컬 qwen이다. 거기서는 규칙 4만 바뀌고 새 규칙은 남아야 한다.
    from api.app.llm.anthropic_client import answer_rules

    monkeypatch.setattr(settings, "answer_backend", "local")
    rules = answer_rules()
    for number in ("9.", "10.", "11.", "12."):
        assert f"\n{number} " in rules


@pytest.mark.parametrize(
    ("question", "period"),
    [
        ("24-1 예산안 지출 합계 얼마로 잡았어?", "24-1"),
        ("다정 2022년 결산 총지출 얼마였어?", "2022년"),
        ("2025-2 장부 잔액 알려줘", "2025-2"),
        ("25년 2학기 MT 어디서 했어?", "25년 2학기"),
    ],
)
def test_a_named_period_adds_a_closing_period_line(question: str, period: str) -> None:
    # Eval C-07 / regression R-02: the system rule alone did not stop 24-2 figures being
    # given as 24-1's, so the period goes in the closing reminder the model reads last.
    # 평가 C-07·회귀셋 R-02: system 규칙만으로는 24-2 수치를 24-1 것으로 답하는 것을 못
    # 막았다. 그래서 모델이 마지막에 읽는 상기 문구에 시기를 넣는다.
    from api.app.rag.answer import answer_reminder

    reminder = answer_reminder(question)
    assert f"'{period} 자료는 없습니다'" in reminder
    assert reminder.startswith("답변 지침:")


def test_year_only_period_accepts_either_semester_of_that_year() -> None:
    from api.app.rag.answer import period_reminder

    line = period_reminder("2027년 운영진 명단 알려줘")
    assert line is not None
    assert "같은 해의 1학기·2학기 자료도 이 시기 자료로 본다" in line
    assert "같은 해의 1학기·2학기" not in (period_reminder("2027-1 운영진 알려줘") or "")
    assert "같은 해의 1학기·2학기" not in (period_reminder("2027년 1학기 운영진 알려줘") or "")


def test_roster_rule_14_is_in_both_backends(monkeypatch: pytest.MonkeyPatch) -> None:
    from api.app.llm.anthropic_client import answer_rules

    expected = (
        "14. 관리자 명단 화면이 만든 운영진 명단 정리 자료(현재 정보로 표시)는 등록된 공식 "
        "명단이다.\n"
        "   운영진 명단을 물으면 이 표의 부서·직책·이름만 그대로 쓰고, 다른 자료의 옛 부서명·옛 "
        "명단은\n"
        "   언급하지 말고 이력으로도 적지 않는다. 표에 없는 직책은 없다고 쓴다."
    )
    assert expected in ANSWER_RULES
    monkeypatch.setattr(settings, "answer_backend", "local")
    assert expected in answer_rules()
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    assert expected in answer_rules()


@pytest.mark.parametrize(
    "question",
    ["원두는 어떻게 보관해?", "물 85℃, 차:물 1:30이면 몇 g이야?", "3.14-1 계산", "010-1234-5678"],
)
def test_no_period_line_without_a_named_period(question: str) -> None:
    from api.app.rag.answer import period_reminder

    assert period_reminder(question) is None


def test_health_question_adds_the_health_line() -> None:
    # Regression R-06: a note's "스트레스를 낮추는 효과" was repeated as a claim.
    # 회귀셋 R-06: 노트의 "스트레스를 낮추는 효과"를 그대로 주장했다.
    from api.app.rag.answer import HEALTH_REMINDER, answer_reminder

    assert HEALTH_REMINDER in answer_reminder("녹차 마시면 스트레스가 풀리고 몸에 좋아?")
    assert HEALTH_REMINDER not in answer_reminder("녹차는 몇 도에서 우려?")


@pytest.mark.parametrize(
    ("question", "limit"),
    [
        ("백차가 뭔지 두 줄로만 설명해줘.", "두 줄"),
        ("세 문장으로 알려줘", "세 문장"),
        ("3줄 요약", "3 줄"),
        ("한 줄로 정리해줘", "한 줄"),
    ],
)
def test_a_line_count_adds_a_closing_line(question: str, limit: str) -> None:
    # Eval 2026-12-17 (R-07): "두 줄로만" came back in 10 lines under BRIEF_REMINDER alone,
    # in 2 sentences with this line (3 runs of 3).
    # 2026-12-17 평가(R-07): BRIEF_REMINDER만으로는 "두 줄로만"이 10줄로 나왔고, 이 줄을
    # 더하자 3번 모두 두 문장으로 나왔다.
    from api.app.rag.answer import answer_reminder, line_limit_reminder

    line = line_limit_reminder(question)
    assert line is not None
    assert f"'{limit}'" in line
    assert line in answer_reminder(question).split("\n")


@pytest.mark.parametrize(
    "question",
    ["백차가 뭐야?", "한 문장씩 번갈아 읽는 법", "줄 서는 순서 알려줘"],
)
def test_no_line_count_adds_no_line(question: str) -> None:
    from api.app.rag.answer import line_limit_reminder

    assert line_limit_reminder(question) is None
