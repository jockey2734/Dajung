"""Search words: a first question goes as written, a later one is written once by the
local model, and contact details never go out.

검색어: 첫 질문은 적힌 그대로, 이어진 질문은 로컬 모델이 한 번 쓰고, 연락처는 나가지
않는다.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.llm import local_llm
from api.app.web.terms import search_words

HISTORY = [
    {"role": "user", "content": "성수동 로스터리 카페 알려줘"},
    {"role": "assistant", "content": "(웹 검색 결과 — 동아리 내부 자료 아님)\n몇 곳이 있어요."},
]


def _model(monkeypatch: pytest.MonkeyPatch, reply: str | Exception) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    def chat_once(prompt: str, **kwargs: Any) -> str:
        calls.append({"prompt": prompt, **kwargs})
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(local_llm, "chat_once", chat_once)
    return calls


def test_a_first_question_is_searched_as_written_without_a_model_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _model(monkeypatch, AssertionError("no model call for a first question"))
    assert search_words("  2027 서울   카페쇼 일정  ", []) == "2027 서울 카페쇼 일정"
    assert calls == []


def test_a_following_question_is_written_once_from_the_earlier_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = _model(monkeypatch, '검색어: "성수동 로스터리 카페 주차"\n(설명)')

    assert search_words("거기 주차 돼?", HISTORY) == "성수동 로스터리 카페 주차"
    (call,) = calls
    assert "직전 질문: 성수동 로스터리 카페 알려줘" in call["prompt"]
    assert "새 질문: 거기 주차 돼?" in call["prompt"]
    # The earlier answer is not shown: only the asker's own earlier question.
    # 앞 답은 보여 주지 않는다: 묻는 사람의 앞 질문만 본다.
    assert "몇 곳이 있어요" not in call["prompt"]


@pytest.mark.parametrize("reply", [RuntimeError("model down"), "", "\n \n"])
def test_the_question_is_searched_when_the_model_gives_nothing(
    monkeypatch: pytest.MonkeyPatch, reply: str | Exception
) -> None:
    _model(monkeypatch, reply)
    assert search_words("거기 주차 돼?", HISTORY) == "거기 주차 돼?"


@pytest.mark.parametrize("history", [[], HISTORY])
def test_contact_details_never_reach_the_search(
    monkeypatch: pytest.MonkeyPatch, history: list[dict[str, str]]
) -> None:
    asked = "010-1234-5678 test@example.com 2020123456 이 가게 어디야"
    # Even a model that copies them back does not get them through.
    # 모델이 그대로 옮겨 적어도 통과하지 못한다.
    _model(monkeypatch, asked)
    words = search_words(asked, history)
    assert "가게" in words
    for leaked in ("1234", "5678", "example.com", "2020123456", "[전화]", "[이메일]", "[학번]"):
        assert leaked not in words


def test_only_contact_details_leave_nothing_to_search(monkeypatch: pytest.MonkeyPatch) -> None:
    _model(monkeypatch, AssertionError("no model call"))
    assert search_words("010-1234-5678", []) == ""


def test_search_words_stay_within_the_length_the_search_takes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _model(monkeypatch, AssertionError("no model call"))
    words = search_words("커피 원두 산지 " * 40, [])
    assert 50 < len(words) <= 100
    assert not words.endswith(" ")
