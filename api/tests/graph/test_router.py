"""Router node cases — local model mocked, fully offline (Dajung.md §9).

라우터 노드 케이스 — 로컬 모델 모킹, 완전 오프라인 (Dajung.md §9).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest

from api.app.core.clock import KST
from api.app.core.config import settings
from api.app.graph.nodes import router as router_mod
from api.app.graph.state import Route, State
from api.app.llm import local_llm


def _state(query: str) -> State:
    return {"query": query, "user": {"id": "u", "email": "e", "role": "staff"}}


def _member_state(query: str) -> State:
    return {"query": query, "user": {"id": "u", "email": "e", "role": "member"}}


async def _fake_chat_factory(response: str | Exception):  # type: ignore[no-untyped-def]
    async def fake_chat(*args: object, **kwargs: object) -> str:
        if isinstance(response, Exception):
            raise response
        return response

    return fake_chat


def _recording_chat(replies: list[str], seen: list[str]):  # type: ignore[no-untyped-def]
    """Replies in order; `seen` collects the user message of each call.

    차례로 답한다. `seen`에는 호출마다의 user 메시지가 쌓인다.
    """

    async def fake_chat(*args: object, **kwargs: Any) -> str:
        seen.append(str(kwargs["messages"][1]["content"]))
        return replies[len(seen) - 1]

    return fake_chat


async def test_the_reply_is_one_route_and_the_node_returns_no_hints(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 운하 2027-01-02: the model gives a route only. Extra keys in a reply are ignored.
    # 운하 2027-01-02: 모델은 라우트만 낸다. 응답에 다른 키가 있어도 읽지 않는다.
    raw = '{"route": "handover_query", "role_hint": "president", "semester_hint": "2025-1"}'
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(raw))
    out = await router_mod.router_node(_state("신임 회장 인수인계"))
    assert out["route"] == Route.HANDOVER_QUERY
    assert set(out) == {
        "route",
        "retries",
        "followup_query",
        "standalone_query",
        "answer_hint",
        "file_format",
        "revise",
    }
    assert out["retries"] == 0
    # The checkpointer keeps State across turns: the last turn's follow-up search text
    # must not leak into this one.
    # 체크포인터가 턴 간 State를 보존한다: 직전 턴의 후속 검색 문장이 새지 않아야 한다.
    assert out["followup_query"] is None


def test_the_rules_describe_every_route() -> None:
    rules = router_mod.ROUTER_SYSTEM
    assert "사람·직책·명단·연락처 같은 사실 조회" in rules
    assert "지금 운영진 누구야" in rules
    assert "새로 맡은 직책에서 할 일·준비·절차를 여러 문서로 종합해 묻는 질문" in rules
    assert "- web_query: 동아리 자료에는 답이 있을 수 없고 인터넷에서 찾아야 하는 질문" in rules
    assert "- chat: 인사, 감사, 맞장구, 잡담" in rules
    # Hints and the file format are no longer asked of the model (운하 2027-01-02).
    # 힌트와 파일 형식은 모델에게 더 묻지 않는다 (운하 2027-01-02).
    assert "hint" not in rules and "file_format" not in rules


def test_the_schema_allows_exactly_the_routes() -> None:
    schema = router_mod.ROUTER_SCHEMA
    assert schema["required"] == ["route"] and schema["additionalProperties"] is False
    assert set(schema["properties"]) == {"route"}
    assert set(schema["properties"]["route"]["enum"]) == {route.value for route in Route}


async def test_the_rules_are_the_system_message_and_the_reply_is_held_to_the_schema(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    async def fake_chat(*args: object, **kwargs: object) -> str:
        captured.update(kwargs)
        return '{"route": "knowledge_query"}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    monkeypatch.setattr(router_mod, "now_kst", lambda: datetime(2026, 7, 26, 9, 30, tzinfo=KST))
    await router_mod.router_node(_state("개완 우리는 법"))

    assert captured["temperature"] == 0.0
    assert captured["json_schema"] == router_mod.ROUTER_SCHEMA
    assert "json_mode" not in captured
    system, user = captured["messages"]
    assert system == {"role": "system", "content": router_mod.ROUTER_SYSTEM}
    # The rules never change between calls; what changes sits in the user message.
    # 규칙은 호출마다 같다. 바뀌는 것은 user 메시지에 있다.
    assert user == {"role": "user", "content": "현재: 2026년 7월 26일\n질문: 개완 우리는 법"}


async def test_handover_choice_is_not_overwritten_by_words(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory('{"route": "handover_query"}'))
    out = await router_mod.router_node(_state("운영진이 학기 초에 뭐부터 해야 해?"))
    assert out["route"] == Route.HANDOVER_QUERY


@pytest.mark.parametrize(
    ("message", "route"),
    [
        ("안녕", Route.CHAT),
        ("동아리 가기 귀찮다", Route.CHAT),
        ("다정 회비 요즘 시세랑 비교해줘", Route.WEB_QUERY),
    ],
)
async def test_the_models_chat_and_web_choices_are_not_overwritten_by_words(
    monkeypatch: pytest.MonkeyPatch, message: str, route: Route
) -> None:
    # 운하 2027-01-02: no phrase list and no word rule. A greeting is placed by the
    # model like any message, and club words in a message do not change its choice.
    # 운하 2027-01-02: 문구 목록도 낱말 규칙도 없다. 인사말도 다른 메시지처럼 모델이
    # 분류하고, 메시지에 동아리 낱말이 있어도 모델의 선택을 바꾸지 않는다.
    calls: list[object] = []

    async def fake_chat(*args: object, **kwargs: object) -> str:
        calls.append(kwargs["messages"])
        return f'{{"route": "{route.value}"}}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    out = await router_mod.router_node(_state(message))
    assert len(calls) == 1
    assert out["route"] == route


async def test_a_web_question_is_searched_in_the_material_where_there_is_no_web_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory('{"route": "web_query"}'))
    question = "올해 월드 바리스타 챔피언십 우승자 누구야"

    # Local backend: nobody has web search.
    # 로컬 백엔드: 누구에게도 웹 검색이 없다.
    monkeypatch.setattr(settings, "answer_backend", "local")
    assert (await router_mod.router_node(_state(question)))["route"] == Route.KNOWLEDGE_QUERY

    # Anthropic backend: 집행부 go to the web, members do not (ADR-034).
    # Anthropic 백엔드: 집행부는 웹으로 가고 부원은 가지 않는다 (ADR-034).
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    assert (await router_mod.router_node(_state(question)))["route"] == Route.WEB_QUERY
    assert (await router_mod.router_node(_member_state(question)))["route"] == (
        Route.KNOWLEDGE_QUERY
    )


async def test_forced_route_also_clears_the_follow_up_search() -> None:
    state = _state("총무 인수인계")
    state["forced_route"] = Route.HANDOVER_QUERY
    state["followup_query"] = "이전 턴 문장"
    out = await router_mod.router_node(state)
    assert out["followup_query"] is None


@pytest.mark.parametrize("picked", [Route.HANDOVER_QUERY, Route.WEB_QUERY, Route.CHAT])
async def test_a_picked_route_is_taken_without_asking_the_model(
    monkeypatch: pytest.MonkeyPatch, picked: Route
) -> None:
    # The offer buttons are picked routes too (운하 2027-01-02).
    # 제안 버튼도 고른 라우트다 (운하 2027-01-02).
    monkeypatch.setattr(
        local_llm, "chat", await _fake_chat_factory(AssertionError("no model call"))
    )
    state = _state("예산안 항목")
    state["forced_route"] = picked
    out = await router_mod.router_node(state)
    assert out["route"] == picked
    assert out["file_format"] is None and out["revise"] is False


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
    # With the model down a greeting is searched like any message: there is no phrase
    # list to catch it (운하 2027-01-02).
    # 모델이 내려가 있으면 인사말도 다른 메시지처럼 검색한다. 잡아낼 문구 목록이 없다
    # (운하 2027-01-02).
    out = await router_mod.router_node(_state("안녕"))
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_the_user_message_includes_only_the_latest_user_question(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[str] = []
    monkeypatch.setattr(local_llm, "chat", _recording_chat(['{"route": "knowledge_query"}'], seen))
    state = _state("그건 어떻게 해?")
    state["history"] = [
        {"role": "user", "content": "오래된 질문"},
        {"role": "assistant", "content": "직전 답변"},
        {"role": "user", "content": "가장 최근\n질문"},
    ]

    await router_mod.router_node(state)

    assert "직전 질문: 가장 최근 질문\n질문: 그건 어떻게 해?" in seen[0]
    assert "오래된 질문" not in seen[0]
    assert "직전 답변" not in seen[0]


async def test_a_members_question_is_classified_by_the_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 운하 2027-01-01: members pass the router too, so the model is asked.
    # 운하 2027-01-01: 부원도 라우터를 지나므로 모델에게 묻는다.
    calls: list[object] = []

    async def fake_chat(*args: object, **kwargs: object) -> str:
        calls.append(kwargs.get("messages"))
        return '{"route": "knowledge_query"}'

    monkeypatch.setattr(local_llm, "chat", fake_chat)
    out = await router_mod.router_node(_member_state("녹차는 몇 도에 우려요?"))

    assert len(calls) == 1
    assert out["route"] == Route.KNOWLEDGE_QUERY


async def test_a_members_handover_result_becomes_a_knowledge_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Members have no handover search (ADR-034).
    # 부원에게는 인수인계 검색이 없다 (ADR-034).
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory('{"route": "handover_query"}'))

    member = await router_mod.router_node(_member_state("신임 회장 인수인계"))
    staff = await router_mod.router_node(_state("신임 회장 인수인계"))

    assert member["route"] == Route.KNOWLEDGE_QUERY
    assert member["followup_query"] is None
    assert staff["route"] == Route.HANDOVER_QUERY


async def test_a_members_handover_words_are_a_knowledge_search_when_the_model_is_down(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(local_llm, "chat", await _fake_chat_factory(ConnectionError("down")))

    out = await router_mod.router_node(_member_state("신임 회장이 처음 맡으면?"))

    assert out["route"] == Route.KNOWLEDGE_QUERY


def test_parse_router_json_pure() -> None:
    assert router_mod.parse_router_json('{"route": "unclear"}')["route"] == "unclear"
    assert router_mod.parse_router_json("garbage") == {}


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
    replies = ['{"route": "unclear"}', '{"route": "handover_query"}']
    monkeypatch.setattr(local_llm, "chat", _recording_chat(replies, seen))
    state = _state("더 자세히 얘기해볼래")
    state["history"] = _HISTORY
    out = await router_mod.router_node(state)
    assert out["route"] == Route.HANDOVER_QUERY
    assert len(seen) == 2
    assert "질문: 다정은 어떤 동아리예요? 더 자세히 얘기해볼래" in seen[1]
    assert "직전 질문" not in seen[1]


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
