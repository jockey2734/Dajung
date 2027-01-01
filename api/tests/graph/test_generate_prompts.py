"""Generate-node prompt composition tests."""

from __future__ import annotations

import re
from typing import Any

import pytest

from api.app.graph.nodes import generate as generate_mod
from api.app.graph.nodes import generate_handover as handover_mod
from api.app.llm import anthropic_client as anthropic_mod
from api.app.llm.anthropic_client import (
    ATTACHMENT_RULE,
    answer_system_blocks,
    fallback_system_blocks,
)
from api.app.rag.answer import (
    BORDERLINE_NOTE,
    BRIEF_REMINDER,
    DETAIL_REMINDER,
    HANDOVER_FORMAT,
    answer_reminder,
    handover_format_for,
    semester_line,
    today_line,
)


def _reranked() -> list[dict[str, Any]]:
    return [
        {
            "payload": {
                "context_header": "[문서: guide.md]",
                "text": "본문",
                "source_file": "guide.md",
                "locator": "p.1",
                "category": "테스트",
                "semester": "2025-1",
            },
            "rerank_score": 0.9,
        }
    ]


def test_generate_node_injects_memory_and_attachment_rule(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["texts"] = [block["text"] for block in system_blocks]
        captured["user_text"] = user_text
        return "답변 [1]"

    monkeypatch.setattr(generate_mod, "complete", fake_complete)
    out = generate_mod.generate_node(
        {
            "query": "현재 질문",
            "reranked": _reranked(),
            "user_memory": "- 총무 업무 진행 중",
            "history": [
                {"role": "user", "content": "앞 질문"},
                {"role": "assistant", "content": "앞 답변"},
            ],
        }
    )

    assert out["answer"] == "답변 [1]"
    assert ATTACHMENT_RULE in captured["texts"]
    assert "## 사용자 컨텍스트\n- 총무 업무 진행 중" in captured["texts"]
    assert "<이전 대화>" in captured["user_text"]
    assert "사용자: 앞 질문" in captured["user_text"]
    assert "다정 AI: 앞 답변" in captured["user_text"]
    assert captured["user_text"].index("</이전 대화>") < captured["user_text"].index(
        "질문: 현재 질문"
    )


def test_generate_handover_injects_memory_and_attachment_rule(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["texts"] = [block["text"] for block in system_blocks]
        captured["user_text"] = user_text
        return "인수인계 답변 [1]"

    monkeypatch.setattr(handover_mod, "complete", fake_complete)
    out = handover_mod.generate_handover(
        {
            "query": "현재 인수인계 질문",
            "reranked": _reranked(),
            "user_memory": "- 회장 인수인계 중",
            "history": [{"role": "user", "content": "직전 역할 질문"}],
        }
    )

    assert out["answer"] == "인수인계 답변 [1]"
    assert ATTACHMENT_RULE in captured["texts"]
    assert "## 사용자 컨텍스트\n- 회장 인수인계 중" in captured["texts"]
    assert captured["user_text"].startswith("<이전 대화>\n")
    assert "사용자: 직전 역할 질문" in captured["user_text"]
    assert captured["user_text"].index("</이전 대화>") < captured["user_text"].index(
        "질문: 현재 인수인계 질문"
    )


def test_generate_node_omits_history_block_when_empty(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, str] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        return "답변 [1]"

    monkeypatch.setattr(generate_mod, "complete", fake_complete)
    generate_mod.generate_node({"query": "새 질문", "reranked": _reranked()})

    assert "<이전 대화>" not in captured["user_text"]


def test_date_block_is_last_uncached_and_preserves_cache_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixed_context = "오늘: 2026년 7월 26일 (일) · 현재 학기: 2026-1 · 여름방학"
    monkeypatch.setattr(anthropic_mod, "date_context", lambda: fixed_context)

    block_sets = [
        answer_system_blocks(),
        answer_system_blocks("- 총무 업무"),
        fallback_system_blocks("web", "- 총무 업무"),
        fallback_system_blocks("plain", "- 총무 업무"),
    ]
    for blocks in block_sets:
        assert blocks[-1]["text"].startswith(f"## 현재 시각\n{fixed_context}\n")
        assert "cache_control" not in blocks[-1]
        assert sum("cache_control" in block for block in blocks) <= 4
        memory_indexes = [
            index
            for index, block in enumerate(blocks)
            if block["text"].startswith("## 사용자 컨텍스트")
        ]
        if memory_indexes:
            assert memory_indexes == [len(blocks) - 2]
        assert "상대 표현" in blocks[-1]["text"]
        assert "자료의 학기와 현재 학기가 다르면" in blocks[-1]["text"]
        assert "미래 일정은 단정하지 않고" in blocks[-1]["text"]


# webapp-spec S30-5: the FX block sits between the question and the 자료 material,
# carries no [n] marker, and rule 7 tells the model it is not a citation source.
# webapp-spec S30-5: 환율 블록은 질문과 자료 사이에 놓이고, [n] 마커가 없으며,
# 규칙 7이 모델에게 인용 출처가 아님을 알린다.
FX_BLOCK = "## 환율 (한국수출입은행 매매기준율, 2026-07-24 고시 기준)\n- 1 CNY = 191.24원"
RULE_7 = (
    "7. 환율 블록은 시스템이 제공한 참고 정보이며 인용 출처가 아니다. [번호] 마커를 붙이지 않는다."
)


def test_generate_node_places_fx_block_before_material_without_marker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["texts"] = [block["text"] for block in system_blocks]
        captured["user_text"] = user_text
        return "답변 [1]"

    monkeypatch.setattr(generate_mod, "complete", fake_complete)
    generate_mod.generate_node(
        {"query": "대홍포 얼마야", "reranked": _reranked(), "fx_block": FX_BLOCK}
    )

    text = captured["user_text"]
    assert text.index("질문: 대홍포 얼마야") < text.index(FX_BLOCK) < text.index("자료:\n[1] ")
    assert re.search(r"\[\d+\][^\n]*## 환율", text) is None
    assert any(RULE_7 in block_text for block_text in captured["texts"])


def test_generate_handover_places_fx_block_before_material(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["texts"] = [block["text"] for block in system_blocks]
        captured["user_text"] = user_text
        return "인수인계 답변 [1]"

    monkeypatch.setattr(handover_mod, "complete", fake_complete)
    handover_mod.generate_handover(
        {
            "query": "타오바오 공구 인수인계",
            "reranked": _reranked(),
            "fx_block": FX_BLOCK,
        }
    )

    text = captured["user_text"]
    question_at = text.index("질문: 타오바오 공구 인수인계")
    assert question_at < text.index(FX_BLOCK) < text.index("자료:\n[1] ")
    assert re.search(r"\[\d+\][^\n]*## 환율", text) is None
    assert any(RULE_7 in block_text for block_text in captured["texts"])


def test_generate_nodes_omit_fx_block_when_absent(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, str] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        return "답변 [1]"

    monkeypatch.setattr(generate_mod, "complete", fake_complete)
    generate_mod.generate_node({"query": "새 질문", "reranked": _reranked()})
    assert "## 환율" not in captured["user_text"]

    monkeypatch.setattr(handover_mod, "complete", fake_complete)
    handover_mod.generate_handover({"query": "인수인계 질문", "reranked": _reranked()})
    assert "## 환율" not in captured["user_text"]


def test_generate_handover_says_which_semesters_the_relative_words_mean(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Retrieval does not filter by semester. The code works out which semesters "이번
    # 학기" and "지난 학기" mean and tells the answer model; the router no longer
    # extracts a role or a semester (운하 2027-01-02).
    # 검색은 학기로 거르지 않는다. "이번 학기"와 "지난 학기"가 어느 학기인지는 코드가
    # 계산해 답변 모델에 알려 준다. 라우터는 직책도 학기도 더 뽑지 않는다
    # (운하 2027-01-02).
    captured: dict[str, str] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        return "인수인계 답변 [1]"

    monkeypatch.setattr(handover_mod, "complete", fake_complete)
    monkeypatch.setattr(
        handover_mod, "semester_line", lambda: "'이번 학기'는 2099-2, '지난 학기'는 2099-1다."
    )
    handover_mod.generate_handover({"query": "지난 학기 행사 준비", "reranked": _reranked()})
    text = captured["user_text"]
    assert text.index("질문: 지난 학기 행사 준비") < text.index(today_line())
    assert text.endswith(f"{today_line()}\n'이번 학기'는 2099-2, '지난 학기'는 2099-1다.")
    assert "질문자 직책" not in text
    assert "질문 기준 학기" not in text


def _capture_user_text(monkeypatch: pytest.MonkeyPatch, module: Any) -> dict[str, str]:
    captured: dict[str, str] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        return "답변 [1]"

    monkeypatch.setattr(module, "complete", fake_complete)
    return captured


def test_generate_node_puts_term_notes_before_material(monkeypatch: pytest.MonkeyPatch) -> None:
    captured = _capture_user_text(monkeypatch, generate_mod)
    generate_mod.generate_node(
        {"query": "질문", "reranked": _reranked(), "kg_block": "## 용어 메모\n- 메모"}
    )
    assert "## 용어 메모\n- 메모\n\n자료:\n" in captured["user_text"]


def test_generate_handover_puts_term_notes_before_material(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _capture_user_text(monkeypatch, handover_mod)
    handover_mod.generate_handover(
        {"query": "질문", "reranked": _reranked(), "kg_block": "## 용어 메모\n- 메모"}
    )
    assert "## 용어 메모\n- 메모\n\n자료:\n" in captured["user_text"]


def test_rate_block_then_term_notes_then_material(monkeypatch: pytest.MonkeyPatch) -> None:
    captured = _capture_user_text(monkeypatch, generate_mod)
    generate_mod.generate_node(
        {
            "query": "질문",
            "reranked": _reranked(),
            "fx_block": "## 환율",
            "kg_block": "## 용어 메모\n- 메모",
        }
    )
    text = captured["user_text"]
    assert text.index("## 환율") < text.index("## 용어 메모") < text.index("자료:\n")


@pytest.mark.parametrize("module", [generate_mod, handover_mod])
def test_borderline_turn_gets_the_caution_note_before_the_material(
    monkeypatch: pytest.MonkeyPatch, module: Any
) -> None:
    captured = _capture_user_text(monkeypatch, module)
    node = generate_mod.generate_node if module is generate_mod else handover_mod.generate_handover
    node(
        {
            "query": "질문",
            "reranked": _reranked(),
            "kg_block": "## 용어 메모\n- 메모",
            "rerank_borderline": True,
        }
    )
    text = captured["user_text"]
    assert f"## 용어 메모\n- 메모\n\n{BORDERLINE_NOTE}\n\n자료:\n" in text


@pytest.mark.parametrize("module", [generate_mod, handover_mod])
def test_confident_turn_has_no_caution_note(monkeypatch: pytest.MonkeyPatch, module: Any) -> None:
    captured = _capture_user_text(monkeypatch, module)
    node = generate_mod.generate_node if module is generate_mod else handover_mod.generate_handover
    node({"query": "질문", "reranked": _reranked(), "rerank_borderline": False})
    assert BORDERLINE_NOTE not in captured["user_text"]


def test_handover_sections_are_only_for_handover_overviews(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Live 2026-12-06: the four fixed sections turned "25-1 예산안 항목을 리스트로" into
    # a plan that named 1-3 of the sheet's 13 items; the knowledge answer named 11-12.
    # 2026-12-06 실측: 고정 4개 섹션 탓에 "25-1 예산안 항목을 리스트로"가 시트 항목
    # 13개 중 1~3개만 적은 계획이 됐다. 지식 답변은 11~12개를 적었다.
    captured: dict[str, str] = {}

    def fake_complete(**kwargs: Any) -> str:
        captured["user_text"] = kwargs["user_text"]
        return "답 [1]"

    monkeypatch.setattr(handover_mod, "complete", fake_complete)
    handover_mod.generate_handover({"query": "총무 인수인계 해줘", "reranked": _reranked()})
    assert HANDOVER_FORMAT in captured["user_text"]

    # Telling qwen3.5:9b "sections only for overviews" was not enough (replay 2026-12-06:
    # "예산안 세부 항목들을 알려줘" still came back in four sections), so code decides.
    # qwen3.5:9b에 "전반 질문에만 섹션"이라고 말하는 것으로는 부족했다(2026-12-06 재현:
    # "예산안 세부 항목들을 알려줘"도 4개 섹션). 그래서 코드가 정한다.
    handover_mod.generate_handover(
        {"query": "25-1 예산안 항목들을 리스트로 뽑아봐.", "reranked": _reranked()}
    )
    assert "## 해야 할 일" not in captured["user_text"]


@pytest.mark.parametrize(
    ("question", "sections"),
    [
        ("총무 인수인계 내용 알려줘", True),
        ("신임 회장이 해야 할 일 알려줘", True),
        ("총무가 맡은 일 정리해줘", True),
        ("예산안 세부 항목들을 알려줘", False),
        ("리스트 명칭만 뽑아줘. 지출예산안 시트만", False),
    ],
)
def test_the_four_sections_follow_the_question(question: str, sections: bool) -> None:
    # One rule for the chat graph and the CLI (answer.ask).
    # 채팅 그래프와 CLI(answer.ask)가 같은 규칙을 쓴다.
    assert handover_format_for(question) == (HANDOVER_FORMAT if sections else "")


@pytest.mark.parametrize(
    ("question", "brief"),
    [
        ("리스트 명칭만 뽑아줘. 지출예산안 시트만", True),
        ("항목 이름만 알려줘", True),
        ("짧게 요약해줘", True),
        ("간단히 말해줘", True),
        ("한 줄로 정리해줘", True),
        ("백차가 뭔지 두 줄로만 설명해줘.", True),
        ("세 문장으로 알려줘", True),
        ("3줄 요약", True),
        ("25-1 예산안 항목들을 리스트로 뽑아봐.", False),
        ("지출예산안 시트만 보여줘", False),
        ("다정 세미나는 몇 시에 해?", False),
        ("회비는 얼마예요?", False),
    ],
)
def test_the_closing_reminder_follows_a_format_limit(question: str, brief: bool) -> None:
    # Live 2026-12-06: with the detail reminder, "리스트 명칭만 뽑아줘" came back with 19
    # amounts in 1 of 3 runs; qwen3.5:9b skips "if the user set a format" clauses, so the
    # code picks the reminder. A sheet or semester limit ("시트만") narrows scope, not form.
    # 2026-12-06 실측: 자세히 상기 문구에서 "리스트 명칭만 뽑아줘"가 3번 중 1번 금액 19개를
    # 붙였다. qwen3.5:9b는 '형식을 정했으면' 조건을 건너뛰어 코드가 문구를 고른다.
    # 시트·학기 한정("시트만")은 형식이 아니라 범위다.
    # The first line is the form line; a named period ("25-1") may add a line after it.
    # 첫 줄이 형식 지침이다. 시기("25-1")가 있으면 그 뒤에 한 줄이 더 붙을 수 있다.
    first = answer_reminder(question).split("\n", 1)[0]
    assert first == (BRIEF_REMINDER if brief else DETAIL_REMINDER)


def test_both_generators_close_with_the_reminder(monkeypatch: pytest.MonkeyPatch) -> None:
    # The model reads the end of a 6,000-token prompt last; the tone file's "answer in
    # detail" sits at the top.
    # 모델은 6,000토큰 프롬프트의 끝을 마지막에 읽는다. 톤 파일의 '자세히'는 맨 앞에 있다.
    captured: dict[str, str] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        return "답변 [1]"

    monkeypatch.setattr(generate_mod, "complete", fake_complete)
    generate_mod.generate_node({"query": "회비는 얼마예요?", "reranked": _reranked()})
    assert captured["user_text"].endswith(f"{DETAIL_REMINDER}\n{today_line()}")

    monkeypatch.setattr(handover_mod, "complete", fake_complete)
    handover_mod.generate_handover({"query": "총무 업무 이름만 알려줘", "reranked": _reranked()})
    assert captured["user_text"].endswith(f"{BRIEF_REMINDER}\n{today_line()}\n{semester_line()}")


def test_admin_roster_sources_add_the_roster_line_last(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from api.app.rag.answer import ROSTER_REMINDER

    captured: dict[str, str] = {}

    def fake_complete(
        model: str,
        system_blocks: list[dict[str, Any]],
        user_text: str,
        max_tokens: int,
        effort: str | None = None,
        backend: str | None = None,
    ) -> str:
        captured["user_text"] = user_text
        return "답변 [1]"

    for module in (generate_mod, handover_mod):
        monkeypatch.setattr(module, "complete", fake_complete)
    generate_mod.generate_node({"query": "지금 운영진 누구야?", "reranked": _reranked()})
    assert ROSTER_REMINDER not in captured["user_text"]

    roster = _reranked()
    roster[0]["payload"]["doc_type"] = "staff_roster"
    generate_mod.generate_node({"query": "지금 운영진 누구야?", "reranked": roster})
    assert captured["user_text"].endswith(f"{today_line()}\n{ROSTER_REMINDER}")

    handover_mod.generate_handover({"query": "27년 운영진 알어?", "reranked": roster})
    assert captured["user_text"].endswith(f"{today_line()}\n{semester_line()}\n{ROSTER_REMINDER}")

    generate_mod.generate_node({"query": "2027년 운영진 명단 알려줘", "reranked": roster})
    assert "'2027년 자료는 없습니다'" not in captured["user_text"]
    assert captured["user_text"].endswith(f"{today_line()}\n{ROSTER_REMINDER}")


@pytest.mark.parametrize("module", [generate_mod, handover_mod])
def test_a_follow_up_found_by_retry_shows_its_rewrite_under_the_question(
    monkeypatch: pytest.MonkeyPatch, module: Any
) -> None:
    # Eval F-01 (2026-12-18): with only "그중 첫 번째 차는 …" the model once read "우림" as a
    # tea name; the rewrite names the tea. / 평가 F-01: 다시 쓴 질문이 차 이름을 담는다.
    captured = _capture_user_text(monkeypatch, module)
    node = generate_mod.generate_node if module is generate_mod else handover_mod.generate_handover
    node(
        {
            "query": "그중 첫 번째 차는 우림 온도가 몇 도야?",
            "reranked": _reranked(),
            "answer_hint": "기문홍차 우림 온도는 몇 도야?",
        }
    )
    assert (
        "질문: 그중 첫 번째 차는 우림 온도가 몇 도야?\n"
        "질문 해석(앞 대화를 반영해 다시 쓴 것, 참고용): 기문홍차 우림 온도는 몇 도야?\n\n"
    ) in captured["user_text"]


@pytest.mark.parametrize("module", [generate_mod, handover_mod])
def test_no_hint_line_without_a_rewrite(monkeypatch: pytest.MonkeyPatch, module: Any) -> None:
    captured = _capture_user_text(monkeypatch, module)
    node = generate_mod.generate_node if module is generate_mod else handover_mod.generate_handover
    node({"query": "질문", "reranked": _reranked(), "answer_hint": None})
    assert "질문 해석" not in captured["user_text"]
