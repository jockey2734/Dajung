"""Rerank node retry decision cases (Dajung.md §9).

리랭크 노드 재시도 결정 케이스 (Dajung.md §9).
"""

from __future__ import annotations

from typing import Any, cast

import pytest

from api.app.core.config import settings
from api.app.graph.nodes import rerank as rerank_mod
from api.app.graph.state import Route, State


def _patch_scores(monkeypatch: pytest.MonkeyPatch, scores: list[float]) -> None:
    def fake_rerank(query: str, candidates: list[dict[str, Any]], **_: Any) -> list[dict[str, Any]]:
        return [{"payload": {"i": i}, "rerank_score": s} for i, s in enumerate(scores)]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)


@pytest.fixture(autouse=True)
def _thresholds(monkeypatch: pytest.MonkeyPatch) -> None:
    # Pin the floor and the confident line so these cases don't drift with defaults.
    # 기본값이 바뀌어도 케이스가 흔들리지 않게 하한과 확신선을 고정한다.
    monkeypatch.setattr(settings, "rerank_threshold", 0.2)
    monkeypatch.setattr(settings, "rerank_confident", 0.5)
    # No local model in unit tests: the standalone rewrite is off unless a test sets it.
    # 단위 테스트에는 로컬 모델이 없다: 테스트가 정하지 않으면 독립 질문 재작성은 없다.
    monkeypatch.setattr(rerank_mod, "standalone_question", lambda question, history: None)


_EARLIER = [
    {"role": "user", "content": "다정은 어떤 동아리예요?"},
    {"role": "assistant", "content": "답변 [1]"},
]


def _state(
    route: Route,
    retries: int,
    question: str = "q",
    history: list[dict[str, str]] | None = None,
) -> State:
    state: State = {
        "query": question,
        "route": route,
        "retries": retries,
        "candidates": [{"payload": {}, "score": 1.0}],
    }
    if history is not None:
        state["history"] = history
    return state


def test_low_score_follow_up_searches_again_with_the_previous_question(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _patch_scores(monkeypatch, [0.1])
    out = rerank_mod.rerank_node(_state(Route.HANDOVER_QUERY, 0, "더 자세히 설명해봐", _EARLIER))
    assert out["route_after"] == "retrieve_handover"
    assert out["retries"] == 1
    assert out["followup_query"] == "다정은 어떤 동아리예요? 더 자세히 설명해봐"


def test_low_score_without_an_earlier_question_gives_up_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Search is deterministic: running the same search again finds the same chunks, and
    # each pass costs about 46 seconds of CPU reranking (live, 2026-12-06).
    # 검색은 결정적이다: 같은 검색을 다시 해도 같은 청크가 나오고, 한 번에 CPU 리랭크
    # 약 46초가 든다 (2026-12-06 실측).
    _patch_scores(monkeypatch, [0.1])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0, "더 자세히 설명해봐"))
    assert out["route_after"] == "offer_web"
    assert "retries" not in out


def test_low_score_standalone_question_does_not_borrow_the_previous_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _patch_scores(monkeypatch, [0.1])
    question = "에스프레소 그라인더 청소는 얼마나 자주 해요?"
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0, question, _EARLIER))
    assert out["route_after"] == "offer_web"


def test_the_follow_up_search_is_tried_once(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.1])
    state = _state(Route.KNOWLEDGE_QUERY, 1, "더 자세히 설명해봐", _EARLIER)
    state["followup_query"] = "다정은 어떤 동아리예요? 더 자세히 설명해봐"
    out = rerank_mod.rerank_node(state)
    assert out["route_after"] == "offer_web"


def test_no_retry_budget_means_no_follow_up_search(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.1])
    monkeypatch.setattr(settings, "max_retries", 0)
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0, "더 자세히", _EARLIER))
    assert out["route_after"] == "offer_web"


def test_low_score_after_retry_offers_web(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.1])
    out = rerank_mod.rerank_node(_state(Route.HANDOVER_QUERY, settings.max_retries))
    assert out["route_after"] == "offer_web"
    assert "retries" not in out


def test_good_score_goes_straight_to_generate(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.8, 0.6])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0))
    assert out["route_after"] == "generate"


def test_confident_score_is_not_borderline(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.8, 0.6])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0))
    assert out["rerank_borderline"] is False


def test_score_between_floor_and_confident_generates_with_caution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 0.2 <= top < 0.5: answer, but flag it so generation says what the material lacks.
    # 0.2 <= 1위 < 0.5: 답하되, 생성이 자료에 없는 부분을 말하도록 표시한다.
    _patch_scores(monkeypatch, [0.3])
    out = rerank_mod.rerank_node(_state(Route.HANDOVER_QUERY, 0))
    assert out["route_after"] == "generate_handover"
    assert out["rerank_borderline"] is True
    assert "retries" not in out


def test_empty_candidates_offer_web(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [])
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, settings.max_retries))
    assert out["route_after"] == "offer_web"
    assert out["reranked"] == []


def test_route_after_rerank_pure_lookup() -> None:
    assert rerank_mod.route_after_rerank({"route_after": "generate"}) == "generate"


def test_a_still_low_follow_up_tries_its_standalone_rewrite_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Live 2026-12-06: "6시에 진행됐던 적은 없어?" scored 0.013 with the earlier question
    # ("저녁 6시 아니야?", no topic either); a standalone rewrite is the last try.
    # 2026-12-06 실측: "6시에 진행됐던 적은 없어?"는 앞 질문("저녁 6시 아니야?", 역시 주제
    # 없음)을 붙여도 0.013이었다. 독립 질문 재작성이 마지막 시도다.
    _patch_scores(monkeypatch, [0.1])
    rewrite = "다정 세미나가 저녁 6시에 진행된 적이 있어?"
    monkeypatch.setattr(rerank_mod, "standalone_question", lambda question, history: rewrite)
    state = _state(Route.KNOWLEDGE_QUERY, 1, "더 자세히 설명해봐", _EARLIER)
    state["followup_query"] = "다정은 어떤 동아리예요? 더 자세히 설명해봐"
    out = rerank_mod.rerank_node(state)
    assert out["route_after"] == "retrieve_knowledge"
    assert out["followup_query"] == rewrite
    assert out["standalone_query"] == rewrite
    assert out["retries"] == 2

    out = rerank_mod.rerank_node(cast(State, {**state, **out}))
    assert out["route_after"] == "offer_web"


def test_a_good_first_follow_up_search_never_asks_for_a_rewrite(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The rewrite narrows some follow-ups (live: "더 자세히 얘기해볼래" 0.986 -> 0.436), so
    # it is never used while an earlier search scores well.
    # 재작성은 후속을 좁히기도 해서(실측: "더 자세히 얘기해볼래" 0.986 -> 0.436) 앞의
    # 검색이 잘 나오면 쓰지 않는다.
    _patch_scores(monkeypatch, [0.9])

    def boom(question: str, history: list[dict[str, str]]) -> str:
        raise AssertionError("no rewrite when the search scores well")

    monkeypatch.setattr(rerank_mod, "standalone_question", boom)
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0, "더 자세히", _EARLIER))
    assert out["route_after"] == "generate"


def test_a_minutes_question_asks_for_minutes_first_and_cuts_on_the_best_score(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Eval D-03 (2026-12-18): minutes put first can score below the rest; the cut must
    # still look at the best score, or the answer would be dropped.
    # 평가 D-03 (2026-12-18): 앞에 둔 회의록은 나머지보다 낮을 수 있다. 컷은 여전히 가장
    # 높은 점수를 봐야 답이 버려지지 않는다.
    seen: dict[str, Any] = {}

    def fake_rerank(
        query: str, candidates: list[dict[str, Any]], **kwargs: Any
    ) -> list[dict[str, Any]]:
        seen.update(kwargs)
        return [{"payload": {}, "rerank_score": 0.03}, {"payload": {}, "rerank_score": 0.56}]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)
    out = rerank_mod.rerank_node(
        _state(Route.KNOWLEDGE_QUERY, 0, "회의록에서 예산 관련해서 결정한 내용 있어?")
    )
    assert seen == {"minutes_first": True}
    assert out["route_after"] == "generate"
    assert out["rerank_borderline"] is False


def test_other_questions_do_not_ask_for_minutes_first(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: dict[str, Any] = {}

    def fake_rerank(
        query: str, candidates: list[dict[str, Any]], **kwargs: Any
    ) -> list[dict[str, Any]]:
        seen.update(kwargs)
        return [{"payload": {}, "rerank_score": 0.9}]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)
    rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0, "회의는 보통 언제 해?"))
    assert seen == {"minutes_first": False}


def test_a_follow_up_found_by_its_retry_gets_a_rewrite_for_the_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Eval F-01 (2026-12-18): the merged search text passed (0.418), but the answer model
    # saw only "그중 첫 번째 차는 …". / 평가 F-01: 답변 모델은 메시지만 봤다.
    _patch_scores(monkeypatch, [0.418])
    asked: list[str] = []

    def rewrite(question: str, history: list[dict[str, str]]) -> str:
        asked.append(question)
        return "기문홍차 우림 온도는 몇 도야?"

    monkeypatch.setattr(rerank_mod, "standalone_question", rewrite)
    state = _state(Route.KNOWLEDGE_QUERY, 1, "그중 첫 번째 차는 몇 도야?", _EARLIER)
    state["followup_query"] = "다정은 어떤 동아리예요? 그중 첫 번째 차는 몇 도야?"
    out = rerank_mod.rerank_node(state)
    assert out["route_after"] == "generate"
    assert out["answer_hint"] == "기문홍차 우림 온도는 몇 도야?"
    assert asked == ["그중 첫 번째 차는 몇 도야?"]


def test_the_second_retry_rewrite_is_reused_for_the_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _patch_scores(monkeypatch, [0.9])

    def no_call(question: str, history: list[dict[str, str]]) -> str:
        raise AssertionError("the rewrite already exists")

    monkeypatch.setattr(rerank_mod, "standalone_question", no_call)
    state = _state(Route.HANDOVER_QUERY, 2, "그럼 학기 초엔?", _EARLIER)
    state["followup_query"] = "총무는 학기 초에 무엇부터 해?"
    state["standalone_query"] = "총무는 학기 초에 무엇부터 해?"
    out = rerank_mod.rerank_node(state)
    assert out["answer_hint"] == "총무는 학기 초에 무엇부터 해?"


def test_a_question_answered_on_its_own_gets_no_rewrite(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_scores(monkeypatch, [0.9])

    def no_call(question: str, history: list[dict[str, str]]) -> str:
        raise AssertionError("no follow-up retry ran")

    monkeypatch.setattr(rerank_mod, "standalone_question", no_call)
    out = rerank_mod.rerank_node(_state(Route.KNOWLEDGE_QUERY, 0, "기문홍차 몇 도?", _EARLIER))
    assert "answer_hint" not in out
