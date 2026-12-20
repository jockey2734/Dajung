"""Number-unit spacing fix for local answers (운하 2026-12-20).

로컬 답의 숫자-단위 띄어쓰기 고침 (운하 2026-12-20).
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.core.config import settings
from api.app.llm import anthropic_client, chat_backend, ollama_client
from api.app.llm.number_spacing import fix_number_spacing


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ("2026 년 1 월", "2026년 1월"),
        ("8 월 4 일", "8월 4일"),
        ("1 월에 만나요", "1월에 만나요"),
        ("8 월부터 시작", "8월부터 시작"),
        ("2 학기는 아니다", "2학기는 아니다"),
        ("3 명이 왔다", "3명이 왔다"),
        ("1,000 원입니다", "1,000원입니다"),
        ("2 차 세미나", "2차 세미나"),
        ("3 일째", "3일째"),
        ("2026   년", "2026년"),
        ("2026 년.", "2026년."),
    ],
)
def test_attaches_number_and_unit(given: str, expected: str) -> None:
    assert fix_number_spacing(given) == expected


@pytest.mark.parametrize(
    "text",
    [
        "3 일반 회원",
        "2 명예 회원",
        "2 학년 학생",
        "1 시간 걸려요",
        "2 개월 걸려요",
        "[7] 참고",
        "2026\n년",
    ],
)
def test_leaves_other_words_and_boundaries_alone(text: str) -> None:
    assert fix_number_spacing(text) == text


def test_skips_fenced_and_inline_code() -> None:
    text = "바깥 2026 년 `2026 년`\n```\n2026 년 1 월\n```\n끝 1 월"
    assert fix_number_spacing(text) == "바깥 2026년 `2026 년`\n```\n2026 년 1 월\n```\n끝 1월"


def test_local_backend_applies_number_spacing(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    def fake_chat_once(host: str, model: str, prompt: str, **kwargs: Any) -> str:
        calls.append(prompt)
        return "2026 년 1 월에 만나요 [1]."

    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(ollama_client, "chat_once", fake_chat_once)
    monkeypatch.setattr(
        anthropic_client, "complete", lambda *args, **kwargs: pytest.fail("anthropic called")
    )

    out = chat_backend.complete("m", [{"type": "text", "text": "규칙"}], "질문", 100)

    assert out == "2026년 1월에 만나요 [1]."
    assert len(calls) == 1


def test_anthropic_backend_is_not_changed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    monkeypatch.setattr(anthropic_client, "complete", lambda *args, **kwargs: "2026 년 1 월")
    monkeypatch.setattr(
        ollama_client, "chat_once", lambda *args, **kwargs: pytest.fail("local called")
    )

    assert (
        chat_backend.complete("m", [{"type": "text", "text": "규칙"}], "질문", 100)
        == "2026 년 1 월"
    )
