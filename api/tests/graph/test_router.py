"""Router node cases — local model mocked, fully offline (Dajung.md §9).

라우터 노드 케이스 — 로컬 모델 모킹, 완전 오프라인 (Dajung.md §9).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest

from api.app.core.clock import KST
from api.app.graph.nodes import router as router_mod
from api.app.graph.state import Route, State
from api.app.llm import local_llm


def _state(query: str) -> State:
    return {"query": query, "user": {"id": "u", "email": "e", "role": "staff"}}


async def _fake_chat_factory(response: str | Exception):  # type: ignore[no-untyped-def]
    async def fake_chat(*args: object, **kwargs: object) -> str:
        if isinstance(response, Exception):
            raise response
        return response

    return fake_chat


async def test_valid_json_parsed(monkeypatch: pytest.MonkeyPatch) -> None:
    raw = (
        '{"route": "handover_query", "role_hint": "president",'
        ' "semester_hint": "2025-1", "topic_hint": null}'
    )
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(raw))
    out = await router_mod.router_node(_state("신임 회장 인수인계"))
    assert out["route"] == Route.HANDOVER_QUERY
    assert out["role_hint"] == "president"
    assert out["semester_hint"] == "2025-1"
    assert out["retries"] == 0
    # The checkpointer keeps State across turns: the last turn's follow-up search text
    # must not leak into this one.
    # 체크포인터가 턴 간 State를 보존한다: 직전 턴의 후속 검색 문장이 새지 않아야 한다.
    assert out["followup_query"] is None


def test_router_prompt_describes_fact_lookups_as_knowledge() -> None:
    assert "사람·직책·명단·연락처 같은 사실 조회" in router_mod.ROUTER_PROMPT
    assert "지금 운영진 누구야" in router_mod.ROUTER_PROMPT
    assert "새로 맡은 직책에서 할 일·준비·절차를 여러 문서로 종합해 묻는 질문" in (
        router_mod.ROUTER_PROMPT
    )


async def test_handover_choice_is_not_overwritten_by_words(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    raw = '{"route": "handover_query", "role_hint": null, "semester_hint": null}'
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(raw))
    out = await router_mod.router_node(_state("운영진이 학기 초에 뭐부터 해야 해?"))
    assert out["route"] == Route.HANDOVER_QUERY


async def test_forced_route_also_clears_the_follow_up_search() -> None:
    state = _state("총무 인수인계")
    state["forced_route"] = Route.HANDOVER_QUERY
    state["followup_query"] = "이전 턴 문장"
    out = await router_mod.router_node(state)
    assert out["followup_query"] is None


async def test_forced_route_clears_the_last_turns_hints(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The checkpointer keeps State across turns, so a forced turn must not search with
    # the role or semester the model picked for an earlier question.
    # 체크포인터가 턴 간 State를 보존하므로, 강제 턴이 앞 질문에서 모델이 고른 직책·학기로
    # 검색하면 안 된다.
    monkeypatch.setattr(
        local_llm, "chat", await _fake_chat_factory(AssertionError("no model call"))
    )
    state = _state("예산안 항목")
    state["forced_route"] = Route.HANDOVER_QUERY
    state["role_hint"] = "treasurer"
    state["semester_hint"] = "2025-1"
    out = await router_mod.router_node(state)
    assert out["role_hint"] is None
    assert out["semester_hint"] is None
    assert out["topic_hint"] is None


async def test_the_last_turns_route_does_not_force_this_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Live 2026-12-06: after one handover answer, the next 7 turns of the chat logged
    # backend=forced, and an earlier "unclear" turn kept asking again until a restart.
    # 2026-12-06 실측: 인수인계 답 한 번 뒤 이어진 7턴이 모두 backend=forced였고, 앞서
    # unclear가 한 번 나오면 재시작 전까지 계속 되물었다.
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory('{"route": "knowledge_query"}'))
    state = _state("25-1 예산안 항목들을 리스트로 뽑아봐.")
    state["route"] = Route.UNCLEAR
    out = await router_mod.router_node(state)
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_broken_json_defaults_knowledge(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory("응 나는 JSON 못해"))
    out = await router_mod.router_node(_state("아무 질문"))
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_json_blob_salvaged(monkeypatch: pytest.MonkeyPatch) -> None:
    raw = '설명: 아래처럼요\n{"route": "handover_query"}\n끝!'
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(raw))
    out = await router_mod.router_node(_state("음"))
    assert out["route"] == Route.HANDOVER_QUERY


async def test_invalid_route_value_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory('{"route": "budget_query"}'))
    out = await router_mod.router_node(_state("예산?"))
    # budget_query is MVP2 — unknown values fall back to the default route.
    # budget_query는 MVP2 — 미지 값은 기본 라우트로 처리한다.
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_local_model_down_keyword_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(ConnectionError("down")))
    out = await router_mod.router_node(_state("신임 회장이 처음 맡으면?"))
    assert out["route"] == Route.HANDOVER_QUERY
    out = await router_mod.router_node(_state("개완 우리는 법"))
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_router_prompt_includes_only_latest_user_question(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, str] = {}

    async def fake_chat(*args: object, **kwargs: object) -> str:
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        captured["prompt"] = messages[0]["content"]
        return '{"route": "knowledge_query"}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    state = _state("그건 어떻게 해?")
    state["history"] = [
        {"role": "user", "content": "오래된 질문"},
        {"role": "assistant", "content": "직전 답변"},
        {"role": "user", "content": "가장 최근\n질문"},
    ]

    await router_mod.router_node(state)

    assert "직전 질문: 가장 최근 질문" in captured["prompt"]
    assert "오래된 질문" not in captured["prompt"]
    assert "직전 답변" not in captured["prompt"]


async def test_router_prompt_includes_calculated_date_and_semester(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, str] = {}

    async def fake_chat(*args: object, **kwargs: object) -> str:
        messages = kwargs["messages"]
        assert isinstance(messages, list)
        captured["prompt"] = messages[0]["content"]
        return '{"route": "knowledge_query", "semester_hint": "2026-1"}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    monkeypatch.setattr(
        router_mod,
        "now_kst",
        lambda: datetime(2026, 7, 26, 9, 30, tzinfo=KST),
    )

    await router_mod.router_node(_state("이번 학기 총무 업무"))

    assert "현재: 2026년 7월 26일 (학기 2026-1)" in captured["prompt"]
    assert '"이번 학기"는 2026-1' in captured["prompt"]
    # The code computes the previous semester; the model only copies it.
    # 직전 학기는 코드가 계산하고 모델은 옮겨 쓰기만 한다.
    assert '"지난 학기"는 2025-2' in captured["prompt"]
    assert "직전 학기로 해석" not in captured["prompt"]


def _member_state(query: str) -> State:
    return {"query": query, "user": {"id": "u", "email": "e", "role": "member"}}


async def test_a_members_question_is_classified_by_the_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 운하 2027-01-01: members pass the router too, so the model is asked.
    # 운하 2027-01-01: 부원도 라우터를 지나므로 모델에게 묻는다.
    calls: list[object] = []

    async def fake_chat(*args: object, **kwargs: object) -> str:
        calls.append(kwargs.get("messages"))
        return '{"route": "knowledge_query", "role_hint": null, "semester_hint": null}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    out = await router_mod.router_node(_member_state("녹차는 몇 도에 우려요?"))

    assert len(calls) == 1
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_a_members_handover_result_becomes_a_knowledge_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Members have no handover search (ADR-034); the hints go with the route.
    # 부원에게는 인수인계 검색이 없다 (ADR-034). 힌트도 라우트와 함께 버린다.
    raw = (
        '{"route": "handover_query", "role_hint": "president",'
        ' "semester_hint": "2027-1", "topic_hint": "budget"}'
    )
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(raw))

    member = await router_mod.router_node(_member_state("신임 회장 인수인계"))
    staff = await router_mod.router_node(_state("신임 회장 인수인계"))

    assert member["route"] == Route.KNOWLEDGE_QUERY
    assert member["role_hint"] is None
    assert member["semester_hint"] is None
    assert member["topic_hint"] is None
    assert member["followup_query"] is None
    assert staff["route"] == Route.HANDOVER_QUERY
    assert staff["role_hint"] == "president"


async def test_a_members_handover_words_are_a_knowledge_search_when_the_model_is_down(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(ConnectionError("down")))

    out = await router_mod.router_node(_member_state("신임 회장이 처음 맡으면?"))

    assert out["route"] == Route.KNOWLEDGE_QUERY


def test_parse_router_json_pure() -> None:
    assert router_mod.parse_router_json('{"route": "unclear"}')["route"] == "unclear"
    assert router_mod.parse_router_json("garbage") == {}


async def test_router_asks_for_deterministic_json(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, object] = {}

    async def fake_chat(*args: object, **kwargs: object) -> str:
        captured.update(kwargs)
        return '{"route": "knowledge_query"}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    await router_mod.router_node(_state("개완 우리는 법"))
    assert captured["temperature"] == 0.0
    assert captured["json_mode"] is True


def _recording_chat(replies: list[str], seen: list[str]):  # type: ignore[no-untyped-def]
    async def fake_chat(*args: object, **kwargs: Any) -> str:
        seen.append(str(kwargs["messages"][0]["content"]))
        return replies[len(seen) - 1]

    return fake_chat


_HISTORY = [
    {"role": "user", "content": "다정은 어떤 동아리예요?"},
    {"role": "assistant", "content": "다정은 차·커피 동아리입니다 [1]"},
]


async def test_an_unclear_message_is_answered_from_the_knowledge_sources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Owner, 2026-12-06: answer every message instead of asking again (plan L (c)).
    # 운하 2026-12-06: 되묻지 말고 모든 말에 답한다 (L (c)).
    seen: list[str] = []
    monkeypatch.setattr(local_llm, "chat", _recording_chat(['{"route": "unclear"}'], seen))
    out = await router_mod.router_node(_state("음"))
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert len(seen) == 1


async def test_an_unclear_follow_up_is_classified_again_with_the_earlier_question(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Live 2026-12-06: qwen called "더 자세히 얘기해볼래" unclear even with the earlier
    # question shown; asked again with "earlier question + message" it routed 2/2 (plan L (b)).
    # 2026-12-06 실측: qwen은 직전 질문을 보여 줘도 "더 자세히 얘기해볼래"를 unclear로
    # 분류했고, "앞 질문 + 메시지"로 다시 물으면 2/2 라우트됐다 (L (b)).
    seen: list[str] = []
    replies = ['{"route": "unclear"}', '{"route": "handover_query", "role_hint": "treasurer"}']
    monkeypatch.setattr(local_llm, "chat", _recording_chat(replies, seen))
    state = _state("더 자세히 얘기해볼래")
    state["history"] = _HISTORY
    out = await router_mod.router_node(state)
    assert out["route"] == Route.HANDOVER_QUERY
    assert out["role_hint"] == "treasurer"
    assert len(seen) == 2
    assert "질문: 다정은 어떤 동아리예요? 더 자세히 얘기해볼래" in seen[1]


async def test_a_still_unclear_follow_up_falls_back_to_knowledge(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[str] = []
    replies = ['{"route": "unclear"}', '{"route": "unclear"}']
    monkeypatch.setattr(local_llm, "chat", _recording_chat(replies, seen))
    state = _state("더 자세히 얘기해볼래")
    state["history"] = _HISTORY
    out = await router_mod.router_node(state)
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert len(seen) == 2


async def test_a_standalone_unclear_question_is_not_asked_twice(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[str] = []
    monkeypatch.setattr(local_llm, "chat", _recording_chat(['{"route": "unclear"}'], seen))
    state = _state("동아리방 열쇠는 보통 누가 관리하고 어디에 두나요?")
    state["history"] = _HISTORY
    out = await router_mod.router_node(state)
    assert out["route"] == Route.KNOWLEDGE_QUERY
    assert len(seen) == 1
