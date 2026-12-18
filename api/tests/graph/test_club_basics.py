"""Club-basics note added to answers about the club itself (ADR-040).

동아리 자체를 묻는 답에 기본 정보 노트를 더한다 (ADR-040).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from api.app.core.config import settings
from api.app.graph.nodes.club_basics import club_basics_candidate, club_basics_node
from api.app.rag.answer import CLUB_REMINDER, answer_reminder, build_context, citations_for
from api.app.rag.club_question import asks_about_club

_NOTE = """---
doc_type: club_basics
role: general
sensitivity: low
verified_by: "확인자 (날짜)"
---

# 다정 동아리 기본 정보

## 창립

다정은 2015년에 차 동아리로 활동을 시작했다.
"""


def _write_note(root: Path, text: str = _NOTE) -> None:
    path = root / "knowledge" / settings.club_basics_note
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


@pytest.fixture
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    return tmp_path


def _chunk(name: str) -> dict[str, Any]:
    return {
        "payload": {
            "source_file": name,
            "context_header": f"[문서: {name}]",
            "text": f"{name} 본문",
            "curated": True,
        },
        "score": 0.5,
        "rerank_score": 0.5,
    }


@pytest.mark.parametrize(
    "question",
    [
        "다정은 언제 만들어졌어?",
        "다정이 언제 생겼어?",
        "다정 창립 연도",
        "다정은 어느 학교 동아리야?",
        "다정 몇 년 됐어?",
        "다정 이름 뜻이 뭐야?",
        "우리 동아리 역사 알려줘",
        "다정은 무슨 동아리야?",
        "다정은 언제 시작됐어?",
    ],
)
def test_questions_about_the_club_trigger(question: str) -> None:
    assert asks_about_club(question)


@pytest.mark.parametrize(
    "question",
    [
        # "다정" with no particle names an event, not the club as subject.
        # 조사 없는 "다정"은 동아리가 주어가 아니라 행사 이름이다.
        "다정 세미나는 언제 해?",
        "다정 세미나 언제 시작해?",
        "동아리는 몇 시에 시작해?",
        "다정 회비 얼마야?",
        "다정의 회장은 누구야?",
        "동아리방 어디야?",
        "백차가 뭐야?",
    ],
)
def test_other_questions_do_not_trigger(question: str) -> None:
    assert not asks_about_club(question)


def test_the_note_is_appended_last_without_its_frontmatter(data_dir: Path) -> None:
    _write_note(data_dir)
    state = {"question": "다정은 언제 만들어졌어?", "query": "다정은 언제 만들어졌어?"}
    state["reranked"] = [_chunk("동아리_연혁.md")]  # type: ignore[assignment]
    out = club_basics_node(state)  # type: ignore[arg-type]
    reranked = out["reranked"]
    assert [c["payload"]["source_file"] for c in reranked] == [
        "동아리_연혁.md",
        "동아리_기본_정보.md",
    ]
    text = reranked[1]["payload"]["text"]
    assert "2015년" in text
    # The verifier line in the frontmatter never reaches the prompt.
    # frontmatter의 확인자 줄은 프롬프트에 들어가지 않는다.
    assert "verified_by" not in text and "확인자" not in text
    # The appended note is numbered and citable like any other source.
    # 붙인 노트는 다른 자료처럼 번호가 붙고 인용된다.
    assert "[2] [문서: 동아리_기본_정보.md" in build_context(reranked)
    cited = citations_for("2015년에 시작했습니다 [2].", reranked)
    assert cited[0]["source_file"] == "동아리_기본_정보.md"


def test_no_duplicate_when_the_note_is_already_there(data_dir: Path) -> None:
    _write_note(data_dir)
    state = {"question": "다정은 언제 만들어졌어?", "query": "다정은 언제 만들어졌어?"}
    state["reranked"] = [_chunk("동아리_기본_정보.md")]  # type: ignore[assignment]
    assert club_basics_node(state) == {}  # type: ignore[arg-type]


def test_other_questions_leave_the_material_alone(data_dir: Path) -> None:
    _write_note(data_dir)
    state = {"question": "다정 세미나는 언제 해?", "query": "다정 세미나는 언제 해?"}
    state["reranked"] = [_chunk("세미나.md")]  # type: ignore[assignment]
    assert club_basics_node(state) == {}  # type: ignore[arg-type]


def test_a_missing_note_changes_nothing(data_dir: Path) -> None:
    state = {"question": "다정은 언제 만들어졌어?", "query": "다정은 언제 만들어졌어?"}
    state["reranked"] = [_chunk("동아리_연혁.md")]  # type: ignore[assignment]
    assert club_basics_node(state) == {}  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "frontmatter",
    ["role: staff", "restricted: true", "sensitivity: high"],
)
def test_a_note_not_everyone_may_read_is_never_added(data_dir: Path, frontmatter: str) -> None:
    # Members get this note too, so it must be readable by every role.
    # 부원도 이 노트를 받으므로 모든 역할이 읽을 수 있어야 한다.
    _write_note(data_dir, f"---\n{frontmatter}\n---\n\n다정은 2015년에 시작했다.\n")
    assert club_basics_candidate() is None


def test_an_edit_shows_up_on_the_next_answer(data_dir: Path) -> None:
    # Read at answer time: no cached copy to drift from the note.
    # 답할 때 읽는다: 노트와 어긋날 사본이 없다.
    _write_note(data_dir)
    first = club_basics_candidate()
    _write_note(data_dir, _NOTE.replace("2015년", "2015년 봄"))
    second = club_basics_candidate()
    assert first is not None and second is not None
    assert "2015년 봄" in second["payload"]["text"]
    assert "2015년 봄" not in first["payload"]["text"]


def test_no_material_means_nothing_to_add(data_dir: Path) -> None:
    # A cut turn never reaches this node; an empty list stays empty here too.
    # 컷 턴은 이 노드에 오지 않는다. 빈 목록도 여기서 그대로 둔다.
    _write_note(data_dir)
    state = {
        "question": "다정은 언제 만들어졌어?",
        "query": "다정은 언제 만들어졌어?",
        "reranked": [],
    }
    assert club_basics_node(state) == {}  # type: ignore[arg-type]


def test_a_cut_question_about_the_club_is_answered_from_the_note(data_dir: Path) -> None:
    # Eval R-04: the reranker scores the false year 0.040, under the cut (운하 2026-12-18).
    # 평가 R-04: 리랭커가 틀린 연도를 0.040으로 매겨 컷 아래다 (운하 2026-12-18).
    _write_note(data_dir)
    question = "다정은 2019년에 만들어졌다던데 맞아?"
    state = {"question": question, "query": question, "route_after": "offer_web"}
    state["reranked"] = [_chunk("핸드드립_기본.md")]  # type: ignore[assignment]
    out = club_basics_node(state)  # type: ignore[arg-type]
    # The cut chunks are dropped: the note is the only material.
    # 컷 아래 청크는 버린다. 노트만 자료다.
    assert [c["payload"]["source_file"] for c in out["reranked"]] == ["동아리_기본_정보.md"]
    assert out["route_after"] == "generate"
    assert out["rerank_borderline"] is False


def test_a_cut_turn_about_something_else_still_ends_without_an_answer(data_dir: Path) -> None:
    _write_note(data_dir)
    state = {"question": "회칙 개정 이력", "query": "회칙 개정 이력", "route_after": "offer_web"}
    assert club_basics_node(state) == {}  # type: ignore[arg-type]


def test_a_cut_question_about_the_club_without_the_note_ends_as_before(data_dir: Path) -> None:
    question = "다정은 언제 만들어졌어?"
    state = {"question": question, "query": question, "route_after": "offer_web"}
    assert club_basics_node(state) == {}  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("question", "expect_answer"),
    [("다정은 2019년에 만들어졌다던데 맞아?", True), ("회칙 개정 이력", False)],
)
async def test_compiled_graph_routes_a_cut_turn_by_question(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch, question: str, expect_answer: bool
) -> None:
    import api.app.graph.graph as graph_mod
    import api.app.graph.nodes.offer_web as ow
    from api.app.graph.state import Route

    _write_note(data_dir)
    captured: dict[str, Any] = {}

    def fake_generate(state: dict[str, Any]) -> dict[str, Any]:
        captured.update(state)
        return {"answer": "아니요, 2015년입니다 [1].", "model_used": "fake"}

    low = [_chunk("핸드드립_기본.md")]
    monkeypatch.setattr(ow, "web_search_available", lambda: False)
    monkeypatch.setattr(
        graph_mod, "router_node", lambda s: {"route": Route.KNOWLEDGE_QUERY, "retries": 0}
    )
    monkeypatch.setattr(graph_mod, "retrieve_knowledge", lambda s: {"candidates": low})
    monkeypatch.setattr(graph_mod, "permission_node", lambda s: {})
    monkeypatch.setattr(
        graph_mod, "rerank_node", lambda s: {"reranked": low, "route_after": "offer_web"}
    )
    monkeypatch.setattr(graph_mod, "generate_node", fake_generate)
    monkeypatch.setattr(graph_mod, "cite_node", lambda s: {"citations": []})

    out = await graph_mod.build_graph().ainvoke(
        {"query": question, "question": question, "user": {"id": "m-1", "role": "member"}},
        {"configurable": {"thread_id": f"cb-{expect_answer}"}},
    )

    if expect_answer:
        files = [c["payload"]["source_file"] for c in captured["reranked"]]
        assert files == ["동아리_기본_정보.md"]
        assert out["answer"] == "아니요, 2015년입니다 [1]."
    else:
        assert not captured
        assert out["answer"] == ow.LOCAL_NO_DOCS_MEMBER_MESSAGE


def test_a_club_question_gets_the_stick_to_the_note_line() -> None:
    # 2026-12-18: with the note alone, "다정 이름 뜻이 뭐야?" got made-up meanings (2 of 2).
    # 2026-12-18: 노트만 주었더니 "다정 이름 뜻이 뭐야?"에 뜻을 지어 붙였다 (2번 중 2번).
    assert answer_reminder("다정 이름 뜻이 뭐야?").split("\n")[-1] == CLUB_REMINDER
    assert CLUB_REMINDER not in answer_reminder("백차가 뭐야?")
