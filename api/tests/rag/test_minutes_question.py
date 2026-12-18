"""Which questions name the meeting minutes (eval D-03, 2026-12-18).

어떤 질문이 회의록을 가리키는지 (평가 D-03, 2026-12-18).
"""

from __future__ import annotations

from typing import Any

import pytest
from qdrant_client.models import Filter, Record, ScoredPoint

from api.app.rag import minutes_question as minutes_mod
from api.app.rag.minutes_question import asks_for_minutes, minutes_filter, with_minutes
from api.app.rag.qdrant_store import build_permission_filter


@pytest.mark.parametrize(
    "question",
    ["회의록에서 예산 관련해서 결정한 내용 있어?", "지난 회의 기록 보여줘", "회의록 목록"],
)
def test_questions_naming_the_minutes(question: str) -> None:
    assert asks_for_minutes(question)


@pytest.mark.parametrize(
    "question",
    ["회의는 보통 언제 해?", "예산안 짜는 법 알려줘", "정기 회의에서 뭐 정해?"],
)
def test_other_questions(question: str) -> None:
    assert not asks_for_minutes(question)


_PRESIDENT = {"id": "p1", "role": "president"}


def _hit(point_id: str) -> ScoredPoint:
    return ScoredPoint(id=point_id, version=0, score=0.5, payload={"text": point_id})


def _record(point_id: str) -> Record:
    return Record(id=point_id, payload={"text": point_id})


def _scroll(monkeypatch: pytest.MonkeyPatch, records: list[Record]) -> list[Any]:
    calls: list[Any] = []

    def fake(flt: Filter | None, limit: int) -> list[Record]:
        calls.append((flt, limit))
        return records

    monkeypatch.setattr(minutes_mod, "scroll_points", fake)
    return calls


def test_a_minutes_question_adds_every_visible_minutes_chunk_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Eval D-03 (2026-12-18): "예산" search missed the minutes that recorded 회비.
    # 평가 D-03 (2026-12-18): "예산" 검색이 회비가 적힌 회의록을 놓쳤다.
    ids = [f"00000000-0000-0000-0000-00000000000{n}" for n in range(3)]
    calls = _scroll(monkeypatch, [_record(ids[0]), _record(ids[1])])
    out = with_minutes("회의록에서 예산 결정 있어?", _PRESIDENT, [_hit(ids[0]), _hit(ids[2])])
    assert [c["payload"]["text"] for c in out] == [ids[0], ids[2], ids[1]]
    assert out[2]["score"] == 0.0
    assert calls == [(minutes_filter(_PRESIDENT), 40)]


def test_other_questions_do_not_scroll(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _scroll(monkeypatch, [])
    out = with_minutes("회비 얼마야?", _PRESIDENT, [_hit("00000000-0000-0000-0000-000000000001")])
    assert len(out) == 1
    assert calls == []


@pytest.mark.parametrize("role", ["staff", "president", "member"])
def test_the_minutes_scroll_keeps_the_search_permission_filter(role: str) -> None:
    # Same permission filter as search: nobody gets a chunk search would not give them.
    # 검색과 같은 권한 필터: 검색이 주지 않을 청크를 받는 사람은 없다.
    user = {"id": "u1", "role": role}
    flt = minutes_filter(user)
    assert flt.must is not None
    assert build_permission_filter(user) in flt.must


def test_the_owner_scroll_is_minutes_only() -> None:
    flt = minutes_filter({"id": "o1", "role": "owner"})
    assert flt.must is not None and len(flt.must) == 1  # type: ignore[arg-type]
