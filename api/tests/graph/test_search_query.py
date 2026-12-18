"""Retrieval reads kg_expand's search_query; rerank scores the user's own question.

검색은 kg_expand의 search_query를 읽고, 리랭크는 사용자의 원 질문으로 점수를 매긴다.
"""

from __future__ import annotations

import sys
import types
from collections.abc import Callable
from typing import Any, cast

import pytest
from qdrant_client.models import Filter

from api.app.graph.nodes import rerank as rerank_mod
from api.app.graph.nodes import retrieve_handover as handover_mod
from api.app.graph.nodes import retrieve_knowledge as knowledge_mod
from api.app.graph.state import Route, State
from api.app.rag import minutes_question as minutes_mod

_USER = {"id": "staff-1", "role": "staff"}
_EXTENDED = "옛가상부 회의록\n관련 용어: 가상부"


class _Vector:
    def __init__(self) -> None:
        self.dense = [1.0, 0.0]
        self.sparse: dict[int, float] = {}


@pytest.fixture
def encoded(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    texts: list[str] = []

    class _Embedder:
        def encode_query(self, query: str) -> _Vector:
            texts.append(query)
            return _Vector()

    # A stand-in embedder module keeps the BGE-M3 model and torch out of this test.
    # 대역 임베더 모듈로 BGE-M3 모델과 torch를 이 테스트에서 빼낸다.
    module = types.ModuleType("api.app.rag.embedder")
    module.Embedder = _Embedder  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "api.app.rag.embedder", module)

    def no_hits(
        dense: list[float], sparse: dict[int, float], flt: Filter | None, limit: int
    ) -> list[Any]:
        return []

    monkeypatch.setattr(knowledge_mod, "hybrid_search", no_hits)
    monkeypatch.setattr(handover_mod, "hybrid_search", no_hits)
    # "회의록" in a question also scrolls the minutes (rag/minutes_question); no Qdrant here.
    # 질문의 "회의록"은 회의록 스크롤도 부른다 (rag/minutes_question). 여기엔 Qdrant가 없다.
    monkeypatch.setattr(minutes_mod, "scroll_points", lambda flt, limit: [])
    return texts


@pytest.mark.parametrize("node", [knowledge_mod.retrieve_knowledge, handover_mod.retrieve_handover])
def test_retrieval_embeds_the_search_query(
    encoded: list[str], node: Callable[[State], dict[str, Any]]
) -> None:
    node({"query": "옛가상부 회의록", "search_query": _EXTENDED, "user": _USER})
    assert encoded == [_EXTENDED]


@pytest.mark.parametrize("node", [knowledge_mod.retrieve_knowledge, handover_mod.retrieve_handover])
def test_follow_up_retry_embeds_the_follow_up_search_text(
    encoded: list[str], node: Callable[[State], dict[str, Any]]
) -> None:
    followup = "다정은 어떤 동아리예요? 더 자세히"
    node(
        {"query": "더 자세히", "search_query": _EXTENDED, "followup_query": followup, "user": _USER}
    )
    assert encoded == [followup]


def test_rerank_scores_the_follow_up_search_text_on_the_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    followup = "다정은 어떤 동아리예요? 더 자세히"
    seen = _rerank_seen(
        monkeypatch, {"query": "더 자세히", "question": "더 자세히", "followup_query": followup}
    )
    assert seen == [followup]


def test_retrieval_uses_the_query_when_nothing_was_added(encoded: list[str]) -> None:
    knowledge_mod.retrieve_knowledge({"query": "차 우리는 법", "search_query": None, "user": _USER})
    assert encoded == ["차 우리는 법"]


def _rerank_seen(monkeypatch: pytest.MonkeyPatch, state: dict[str, Any]) -> list[str]:
    seen: list[str] = []

    def fake_rerank(query: str, candidates: list[dict[str, Any]], **_: Any) -> list[dict[str, Any]]:
        seen.append(query)
        return [{"payload": {}, "rerank_score": 0.9}]

    monkeypatch.setattr(rerank_mod, "rerank", fake_rerank)
    base: dict[str, Any] = {
        "route": Route.KNOWLEDGE_QUERY,
        "candidates": [{"payload": {}, "score": 1.0}],
    }
    rerank_mod.rerank_node(cast(State, base | state))
    return seen


def test_rerank_scores_against_the_question_not_the_search_query(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Added alias words help search recall but drag every rerank score down: measured on
    # live data, "회비 관련 자료 알려줘" fell from 0.174 to 0.006 on its best 회비 chunk.
    # 더한 다른 이름은 검색 재현율을 돕지만 리랭크 점수는 끌어내린다: 실데이터에서
    # "회비 관련 자료 알려줘"의 최고 회비 청크가 0.174에서 0.006으로 떨어졌다.
    seen = _rerank_seen(monkeypatch, {"query": "옛가상부 회의록", "search_query": _EXTENDED})
    assert seen == ["옛가상부 회의록"]


def test_rerank_scores_the_bare_question_without_attachment_blocks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _rerank_seen(
        monkeypatch,
        {
            "query": "옛가상부 회의록\n<attachment>첨부 본문</attachment>",
            "question": "옛가상부 회의록",
            "search_query": _EXTENDED,
        },
    )
    assert seen == ["옛가상부 회의록"]


def test_rerank_scores_the_question_without_its_request_phrase(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _rerank_seen(monkeypatch, {"query": "회비 관련 자료 알려줘"})
    assert seen == ["회비"]


@pytest.mark.parametrize("node", [knowledge_mod.retrieve_knowledge, handover_mod.retrieve_handover])
def test_retrieval_also_searches_the_other_way_of_writing_the_hour(
    encoded: list[str], node: Callable[[State], dict[str, Any]]
) -> None:
    node({"query": "저녁 6시 아니야?", "user": _USER})
    assert encoded == ["저녁 6시 아니야?\n관련 시간: 18시"]


def test_rerank_also_scores_the_other_way_of_writing_the_hour(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen = _rerank_seen(monkeypatch, {"query": "저녁 6시 아니야?"})
    assert seen == ["저녁 6시 아니야?\n관련 시간: 18시"]
