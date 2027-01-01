"""Cut turns: a re-ask for a pick or a topic-less question, else "no material".

컷 턴: 골라 달라는 말이나 주제 없는 질문은 되묻고, 아니면 "자료 없음".
"""

from __future__ import annotations

import pytest

import api.app.graph.nodes.offer_web as ow
from api.app.core.config import settings
from api.app.graph.nodes.offer_web import (
    LOCAL_NO_DOCS_MEMBER_MESSAGE,
    LOCAL_NO_DOCS_STAFF_MESSAGE,
    OFFER_WEB_MESSAGE,
    RECOMMEND_REASK_MESSAGE,
    VAGUE_REASK_MESSAGE,
    offer_web_node,
    reask_message,
)


@pytest.mark.parametrize(
    "question",
    # Eval F-04 and R-10 (2026-12-16/17). / 평가 F-04, R-10.
    [
        "뭐가 맛있어? 추천해줘.",
        "오늘 뭐 마실까?",
        "추천 원두 있어?",
        "하나 골라 줘",
        # Eval H-02 (2026-12-18). / 평가 H-02.
        "다정아 안녕! 나 차가 처음인데 뭐부터 마셔보면 좋을까?",
        "어떤 차부터 마셔야 해?",
        "입문용 차 있어?",
    ],
)
def test_a_request_for_a_pick_asks_for_taste(question: str) -> None:
    assert reask_message(question) == RECOMMEND_REASK_MESSAGE


@pytest.mark.parametrize(
    "question",
    # Eval F-03 and R-09. / 평가 F-03, R-09.
    ["그거 있잖아 그거.", "음… 그거 뭐였지?", "저거 뭐야?", "다정아 그거 뭐였더라"],
)
def test_a_question_naming_nothing_asks_for_the_topic(question: str) -> None:
    assert reask_message(question) == VAGUE_REASK_MESSAGE


@pytest.mark.parametrize(
    "question",
    [
        # A pointing word next to a topic is a real question.
        # 가리키는 말 옆에 주제가 있으면 진짜 질문이다.
        "그 보이차 보관법 알려줘",
        "그거 회비 얼마였지?",
        # Eval R-04 keeps the "no material" answer (known limit).
        # 평가 R-04는 "자료 없음" 답을 그대로 받는다 (알려진 한계).
        "다정은 2019년에 만들어졌다던데 맞아?",
        "회칙 개정 이력",
        # "Where do I start" without a drink is not a tea pick.
        # 마실 것 없는 "뭐부터"는 차 고르기가 아니다.
        "인수인계 뭐부터 해야 해?",
        "총무는 처음인데 뭐부터 하면 돼?",
    ],
)
def test_other_questions_get_no_reask(question: str) -> None:
    assert reask_message(question) is None


def _state(question: str) -> dict[str, object]:
    return {"query": question, "question": question}


def test_the_local_backend_reasks_or_says_no_material(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ow, "web_open_to", lambda user: False)
    out = offer_web_node(_state("오늘 뭐 마실까?"))  # type: ignore[arg-type]
    assert out == {"answer": RECOMMEND_REASK_MESSAGE, "model_used": "none", "citations": []}
    out = offer_web_node(_state("회칙 개정 이력"))  # type: ignore[arg-type]
    assert out["answer"] == LOCAL_NO_DOCS_STAFF_MESSAGE


@pytest.mark.parametrize(
    ("role", "message"),
    [
        ("member", LOCAL_NO_DOCS_MEMBER_MESSAGE),
        ("staff", LOCAL_NO_DOCS_STAFF_MESSAGE),
        ("president", LOCAL_NO_DOCS_STAFF_MESSAGE),
        ("owner", LOCAL_NO_DOCS_STAFF_MESSAGE),
    ],
)
def test_the_no_material_reply_says_where_to_ask(
    monkeypatch: pytest.MonkeyPatch, role: str, message: str
) -> None:
    # Eval U6 2026-12-18: "no material" alone is a 3; members are sent to 집행부, 집행부
    # to the person in charge.
    # 평가 U6 2026-12-18: "자료 없음"만은 3점. 부원은 집행부에게, 집행부는 담당자에게.
    monkeypatch.setattr(ow, "web_open_to", lambda user: False)
    state = {**_state("2027년 회비 얼마야?"), "user": {"id": "u-1", "role": role}}
    assert offer_web_node(state)["answer"] == message  # type: ignore[arg-type]


def test_a_reask_comes_before_the_web_offer(monkeypatch: pytest.MonkeyPatch) -> None:
    # Web search cannot answer "그거 뭐였지?" either: ask first.
    # 웹 검색도 "그거 뭐였지?"에는 답할 수 없다: 먼저 되묻는다.
    monkeypatch.setattr(ow, "web_open_to", lambda user: True)
    out = offer_web_node(_state("음… 그거 뭐였지?"))  # type: ignore[arg-type]
    assert out["answer"] == VAGUE_REASK_MESSAGE
    assert "offer" not in out
    out = offer_web_node(_state("회칙 개정 이력"))  # type: ignore[arg-type]
    assert out["answer"] == OFFER_WEB_MESSAGE
    assert out["offer"] == "web_search"


def test_the_question_wins_over_a_query_with_attachments(monkeypatch: pytest.MonkeyPatch) -> None:
    # query may carry <attachment> blocks; the asker's words are in question.
    # query에는 <attachment> 블록이 붙을 수 있다. 묻는 말은 question에 있다.
    monkeypatch.setattr(ow, "web_open_to", lambda user: False)
    state = {
        "query": "그거 뭐였지?\n<attachment>보이차 보관 메모</attachment>",
        "question": "그거 뭐였지?",
    }
    assert offer_web_node(state)["answer"] == VAGUE_REASK_MESSAGE  # type: ignore[arg-type]


def test_a_member_is_offered_web_search_where_our_own_search_is_set_up(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 운하 2027-01-02: the offer goes to everyone who can use web search.
    # 운하 2027-01-02: 제안은 웹 검색을 쓸 수 있는 모두에게 간다.
    monkeypatch.setattr(settings, "answer_backend", "local")
    state = {**_state("회칙 개정 이력"), "user": {"id": "u-1", "role": "member"}}
    assert offer_web_node(state)["answer"] == LOCAL_NO_DOCS_MEMBER_MESSAGE  # type: ignore[arg-type]
    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    monkeypatch.setattr(settings, "naver_client_secret", "secret-test")
    out = offer_web_node(state)  # type: ignore[arg-type]
    assert out["answer"] == OFFER_WEB_MESSAGE
    assert out["offer"] == "web_search"


def test_anthropic_web_search_is_not_offered_to_a_member(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    member = {**_state("회칙 개정 이력"), "user": {"id": "u-1", "role": "member"}}
    staff = {**_state("회칙 개정 이력"), "user": {"id": "u-2", "role": "staff"}}
    assert offer_web_node(member)["answer"] == LOCAL_NO_DOCS_MEMBER_MESSAGE  # type: ignore[arg-type]
    assert offer_web_node(staff)["offer"] == "web_search"  # type: ignore[arg-type]
