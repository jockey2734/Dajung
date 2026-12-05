"""Session titles: made from the question only, and checked before use.

대화 제목: 질문만으로 만들고, 쓰기 전에 검사한다.
"""

from __future__ import annotations

from typing import Any

import pytest

from api.app.llm import chat_backend
from api.app.llm.session_title import clean_title, make_title, title_prompt


def test_prompt_is_built_from_the_question_alone() -> None:
    # 운하, 2026-12-05: titles like "…찾지 못함" came from the answer, not the question.
    # 운하 2026-12-05: '…찾지 못함' 같은 제목은 질문이 아니라 답에서 왔다.
    prompt = title_prompt("동방 청소 당번은 어떻게 정해?")
    assert prompt.rstrip().endswith("질문: 동방 청소 당번은 어떻게 정해?\n제목:")
    assert "답변" not in prompt


@pytest.mark.parametrize(
    ("raw", "question", "expected"),
    [
        ("회비 관련 자료", "회비 관련 자료 알려줘", "회비 관련 자료"),
        (
            '"개완 우롱차 우리는 온도"',
            "개완으로 우롱차 우리는 온도 알려줘",
            "개완 우롱차 우리는 온도",
        ),
        ("제목: 인수인계 문서 위치.", "인수인계 문서 어디 있어", "인수인계 문서 위치"),
        ("동비 납부 날짜\n추가 설명", "동비 내는 날짜", "동비 납부 날짜"),
        # A short word needs no space.
        # 짧은 한 단어는 띄어쓰기가 없어도 된다.
        ("회비", "회비?", "회비"),
        # Words the question itself used are allowed: "OT", "없".
        # 질문에 있던 단어는 괜찮다: "OT", "없".
        ("신입 부원 OT 준비", "신입 부원 OT 때 뭐 준비해?", "신입 부원 OT 준비"),
        ("회비 없는 학기", "회비 없는 학기 있어?", "회비 없는 학기"),
        ("25-1 예산안 다과비", "25-1 예산안에서 다과비 얼마였어?", "25-1 예산안 다과비"),
        # One one-letter word is normal Korean.
        # 한 글자 단어 하나는 보통 한국어다.
        ("찻장 원두 남은 양", "찻장에 원두 몇 봉지 남았어?", "찻장 원두 남은 양"),
    ],
)
def test_clean_title_keeps_good_titles(raw: str, question: str, expected: str) -> None:
    assert clean_title(raw, question, limit=30) == expected


@pytest.mark.parametrize(
    ("raw", "question"),
    [
        # Live, 2026-12-05 (old prompt): long titles with no spaces.
        # 2026-12-05 실제(이전 프롬프트): 띄어쓰기 없는 긴 제목.
        ("회비자료찾아드리기불가능", "회비 관련 자료 알려줘"),
        ("신입부원OT준비물안내자료", "신입 부원 OT 때 뭐 준비해야 해?"),
        # Live, 2026-12-05 (old prompt): titles about failing to answer.
        # 2026-12-05 실제(이전 프롬프트): 답하지 못했다는 제목.
        ("토스모임 통장권한 이양 방법 없음", "토스뱅크 모임통장 권한 넘기는 법"),
        ("동비 입금일과 금액 확인 불가", "동비 내는 날짜랑 금액"),
        ("자료를 찾지 못함", "이거 뭐야?"),
        ("답변 실패", "회비 알려줘"),
        # Stray Chinese or English the question did not use.
        # 질문에 없던 중국어·영어.
        ("우롱차 冲泡 온도", "우롱차 우리는 온도"),
        ("Oolong 우리는 온도", "우롱차 우리는 온도"),
        # Local model, 2026-12-05 (new prompt): the semester code lost, or the title
        # broken into single letters.
        # 로컬 모델 2026-12-05(새 프롬프트): 학기 표기가 바뀌거나 제목이 한 글자씩 끊김.
        ("25 년 예산안 다과비", "25-1 예산안에서 다과비 얼마였어?"),
        ("25 년도 예산 안 다 과 비", "25-1 예산안에서 다과비 얼마였어?"),
        ("", "회비 알려줘"),
        ("가 " * 16, "회비 알려줘"),
    ],
)
def test_clean_title_rejects_bad_titles(raw: str, question: str) -> None:
    assert clean_title(raw, question, limit=30) == ""


def test_make_title_asks_once_and_cleans_the_reply(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[Any, ...]] = []

    def fake_complete(*args: Any) -> str:
        seen.append(args)
        return '제목: "개완 쓰는 법".'

    monkeypatch.setattr(chat_backend, "complete", fake_complete)
    assert make_title("개완 어떻게 써?", limit=30) == "개완 쓰는 법"
    assert len(seen) == 1
    assert "질문: 개완 어떻게 써?" in seen[0][2]


def test_make_title_gives_up_quietly_on_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*args: Any) -> str:
        raise RuntimeError("model down")

    monkeypatch.setattr(chat_backend, "complete", broken)
    assert make_title("개완 어떻게 써?", limit=30) == ""
