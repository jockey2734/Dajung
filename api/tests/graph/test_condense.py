"""standalone_question: a follow-up rewritten for the last search retry.

standalone_question: 마지막 검색 재시도용으로 후속 메시지를 다시 쓴다.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.graph.condense import standalone_question
from api.app.llm import ollama_client

_HISTORY = [
    {"role": "user", "content": "다정은 어떤 동아리예요?"},
    {"role": "assistant", "content": "다정은 매주 금요일 세미나를 여는 차·커피 동아리입니다 [1]"},
    {"role": "user", "content": "저녁 6시 아니야?"},
    {"role": "assistant", "content": "자료에는 세미나 시간이 학기마다 다르게 적혀 있습니다 [2]"},
]


def _fake(monkeypatch: pytest.MonkeyPatch, reply: str | Exception) -> list[str]:
    prompts: list[str] = []

    def fake_chat_once(host: str, model: str, prompt: str, **kwargs: Any) -> str:
        prompts.append(prompt)
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(ollama_client, "chat_once", fake_chat_once)
    return prompts


def test_a_follow_up_is_rewritten_with_the_earlier_topic(monkeypatch: pytest.MonkeyPatch) -> None:
    # Live 2026-12-06: "6시에 진행됐던 적은 없어?" scored 0.013 even with the earlier
    # question borrowed ("저녁 6시 아니야?" has no topic either); written as a standalone
    # question it scored 0.995.
    # 2026-12-06 실측: "6시에 진행됐던 적은 없어?"는 앞 질문을 빌려도("저녁 6시 아니야?"도
    # 주제 없음) 0.013, 독립 질문으로 쓰면 0.995였다.
    prompts = _fake(monkeypatch, "다정 세미나가 저녁 6시에 진행된 적이 있나요?")
    out = standalone_question("6시에 진행됐던 적은 없어?", _HISTORY)
    assert out == "다정 세미나가 저녁 6시에 진행된 적이 있나요?"
    assert "다정은 어떤 동아리예요?" in prompts[0]
    assert "저녁 6시 아니야?" in prompts[0]
    assert "새 메시지: 6시에 진행됐던 적은 없어?" in prompts[0]


@pytest.mark.parametrize(
    ("question", "history"),
    [
        ("저녁 6시 아니야?", []),
        ("동아리방 열쇠는 보통 누가 관리하고 어디에 두나요?", _HISTORY),
    ],
    ids=["no-history", "standalone-question"],
)
def test_no_rewrite_without_history_or_for_a_standalone_question(
    monkeypatch: pytest.MonkeyPatch, question: str, history: list[dict[str, str]]
) -> None:
    prompts = _fake(monkeypatch, "쓰이면 안 됨")
    assert standalone_question(question, history) is None
    assert prompts == []


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        ('질문: "다정 세미나 시간은?"\n설명은 생략', "다정 세미나 시간은?"),
        (
            "자료에 따르면 다정의 세미나는 6시에 진행된 적이 없어요?",
            "다정의 세미나는 6시에 진행된 적이 없어요?",
        ),
        ("", None),
        ("가" * 300, None),
        (RuntimeError("ollama down"), None),
    ],
    ids=["cleaned", "lead-in", "empty", "too-long", "model-down"],
)
def test_odd_or_failed_rewrites_fall_back_to_the_message(
    monkeypatch: pytest.MonkeyPatch, reply: str | Exception, expected: str | None
) -> None:
    _fake(monkeypatch, reply)
    assert standalone_question("더 자세히 알려줘", _HISTORY) == expected
