"""Closing today-date line in answer prompt nodes (운하 2026-12-20).

답 프롬프트 노드 끝의 오늘 날짜 줄 (운하 2026-12-20).
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph.nodes import generate as generate_mod
from api.app.graph.nodes import generate_handover as handover_mod
from api.app.graph.nodes import plain_generate as plain_mod
from api.app.graph.nodes import web_generate as web_mod
from api.app.graph.state import Route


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


def _capture(monkeypatch: pytest.MonkeyPatch, module: Any) -> dict[str, Any]:
    captured: dict[str, Any] = {}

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


TODAY = "오늘: 2026-12-20 (2026-2학기). '지금'·'현재'는 이 날짜 기준이다."
SEMESTERS = "'이번 학기'는 2026-2, '지난 학기'는 2026-1다."


def test_generate_puts_today_line_last(monkeypatch: pytest.MonkeyPatch) -> None:
    captured = _capture(monkeypatch, generate_mod)
    monkeypatch.setattr(generate_mod, "today_line", lambda: TODAY)

    generate_mod.generate_node({"query": "회비 얼마야?", "reranked": _reranked()})

    assert captured["user_text"].endswith("\n" + TODAY)


def test_generate_handover_closes_with_the_today_and_semester_lines(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _capture(monkeypatch, handover_mod)
    monkeypatch.setattr(handover_mod, "today_line", lambda: TODAY)
    monkeypatch.setattr(handover_mod, "semester_line", lambda: SEMESTERS)

    handover_mod.generate_handover({"query": "인수인계 알려줘", "reranked": _reranked()})

    assert captured["user_text"].endswith(f"\n{TODAY}\n{SEMESTERS}")


def test_plain_answer_puts_today_line_last_but_small_talk_does_not(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = _capture(monkeypatch, plain_mod)
    monkeypatch.setattr(plain_mod, "today_line", lambda: TODAY)

    # The 일반 답 button is a picked route; a message the router placed as chat is
    # small talk (운하 2027-01-02).
    # 일반 답 버튼은 고른 라우트다. 라우터가 대화로 분류한 메시지는 가벼운 말이다
    # (운하 2027-01-02).
    plain_mod.plain_generate_node({"query": "녹차 온도", "forced_route": Route.CHAT})
    assert captured["user_text"].endswith("\n" + TODAY)

    plain_mod.plain_generate_node({"query": "안녕", "forced_route": None})
    assert TODAY not in captured["user_text"]


def test_web_generate_does_not_add_the_local_today_line(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    def fake_web_search(**kwargs: Any) -> tuple[str, list[dict[str, Any]]]:
        captured.update(kwargs)
        return "웹 답", []

    monkeypatch.setattr(web_mod, "web_search_available", lambda: True)
    monkeypatch.setattr(web_mod, "complete_with_web_search", fake_web_search)

    web_mod.web_generate_node({"query": "오늘 날씨"})

    assert "오늘: 2026-" not in captured["user_text"]
    assert captured["user_text"] == "질문: 오늘 날씨"
