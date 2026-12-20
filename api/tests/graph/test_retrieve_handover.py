"""Handover retrieval filter: document family and permission only, never the semester.

인수인계 검색 필터: 문서군과 권한만 — 학기는 절대 걸지 않는다.
The router puts the current semester on most handover questions, and in Qdrant a
`should` next to `must` is a required OR, not a boost. A semester condition therefore
cut every file from another semester, with no semester, or with a year only.
라우터가 인수인계 질문 대부분에 현재 학기를 넣고, Qdrant에서 `must` 옆의 `should`는
가점이 아니라 필수 OR이다. 그래서 학기 조건이 다른 학기·학기 없음·연도만인 파일을
전부 잘라냈다.
The filters run against in-process Qdrant (":memory:") with synthetic points.
필터는 합성 점을 넣은 프로세스 내 Qdrant(":memory:")에 실제로 걸어 본다.
"""

from __future__ import annotations

import sys
import types
from typing import Any

import pytest
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, Filter, PointStruct, VectorParams

from api.app.graph.nodes import retrieve_handover as handover_mod
from api.app.graph.nodes.retrieve_handover import build_handover_filter

# A 집행부 account; "member" is now the normal member role, which sees nothing (ADR-034).
# 집행부 계정. "member"는 이제 아무것도 못 보는 일반 부원 역할이다 (ADR-034).
_STAFF = {"id": "member-1", "role": "staff"}
_OWNER = {"id": "owner-1", "role": "owner"}

# id → (doc_type, semester, restricted, allowed_users)
_POINTS: dict[int, tuple[str, str | None, bool, list[str]]] = {
    1: ("handover", "2099-2", False, []),
    2: ("handover", "2098-1", False, []),
    3: ("handover", None, False, []),
    4: ("handover", "2097", False, []),
    5: ("minutes", "2099-1", False, []),
    6: ("tea_knowledge", "2099-2", False, []),
    7: ("handover", "2099-2", True, []),
    8: ("handover", "2099-2", True, ["member-1"]),
    9: ("staff_roster", None, False, []),
}


def _search(flt: Filter | None) -> set[int]:
    """Return the ids of the synthetic points that pass the filter.

    필터를 통과하는 합성 점의 id를 돌려준다.
    """
    client = QdrantClient(":memory:")
    client.create_collection("t", vectors_config=VectorParams(size=2, distance=Distance.COSINE))
    client.upsert(
        "t",
        points=[
            PointStruct(
                id=point_id,
                vector=[1.0, 0.0],
                payload={
                    "doc_type": doc_type,
                    "semester": semester,
                    "restricted": restricted,
                    "allowed_users": allowed,
                },
            )
            for point_id, (doc_type, semester, restricted, allowed) in _POINTS.items()
        ],
    )
    hits = client.query_points("t", query=[1.0, 0.0], query_filter=flt, limit=20).points
    return {int(hit.id) for hit in hits}


def test_staff_filter_keeps_every_semester_in_the_handover_family() -> None:
    # Other semesters (2), no semester (3), year only (4) all stay; knowledge (6) and
    # restricted without access (7) do not.
    # 다른 학기(2)·학기 없음(3)·연도만(4)은 남고, 지식 문서(6)와 권한 없는 restricted(7)는 빠진다.
    assert _search(build_handover_filter(_STAFF)) == {1, 2, 3, 4, 5, 8, 9}


def test_owner_filter_still_limits_the_document_family() -> None:
    assert _search(build_handover_filter(_OWNER)) == {1, 2, 3, 4, 5, 7, 8, 9}


class _FakeQueryVector:
    def __init__(self) -> None:
        self.dense = [1.0, 0.0]
        self.sparse: dict[int, float] = {}


class _FakeEmbedder:
    def encode_query(self, query: str) -> _FakeQueryVector:
        return _FakeQueryVector()


def test_retrieve_handover_ignores_the_semester_hint(monkeypatch: pytest.MonkeyPatch) -> None:
    # A stand-in embedder module keeps the BGE-M3 model and torch out of this test.
    # 대역 임베더 모듈로 BGE-M3 모델과 torch를 이 테스트에서 빼낸다.
    fake_module = types.ModuleType("api.app.rag.embedder")
    fake_module.Embedder = _FakeEmbedder  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "api.app.rag.embedder", fake_module)
    captured: dict[str, Any] = {}

    def fake_search(
        dense: list[float], sparse: dict[int, float], flt: Filter | None, limit: int
    ) -> list[Any]:
        captured["flt"] = flt
        return []

    monkeypatch.setattr(handover_mod, "hybrid_search", fake_search)
    out = handover_mod.retrieve_handover(
        {"query": "총무 인수인계", "user": _STAFF, "semester_hint": "2099-2"}
    )
    assert out == {"candidates": []}
    assert _search(captured["flt"]) == {1, 2, 3, 4, 5, 8, 9}
