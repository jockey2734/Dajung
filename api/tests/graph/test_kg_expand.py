"""kg_expand node: search words, term notes and pass-through. Made-up words.

kg_expand 노드: 검색어·용어 메모·통과 조건. 지어낸 단어.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from api.app.core.config import settings
from api.app.db.base import Base
from api.app.graph.nodes import kg_expand as kg_expand_mod
from api.app.ingest.terms import parse_terms
from api.app.kg.build import apply_plan, plan_graph
from api.app.kg.expand import OtherNameLink
from api.app.kg.seeds import parse_seeds

_TERMS = parse_terms({"unify": {"예시공간": ["예공"]}, "keep": ["가상부"]})
_LINKS = [OtherNameLink("옛가상부", "가상부", "former", start="2098-1", end="2098-2")]
_CLEARED = {"search_query": None, "kg_block": None}


@pytest.fixture
def loads(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    calls: list[int] = []

    async def fake_load() -> list[OtherNameLink] | None:
        calls.append(1)
        return _LINKS

    monkeypatch.setattr(settings, "kg_enabled", True)
    monkeypatch.setattr(kg_expand_mod, "load_links", fake_load)
    monkeypatch.setattr(kg_expand_mod, "get_terms", lambda: _TERMS)
    return calls


async def test_other_name_question_gets_search_words_and_a_note(loads: list[int]) -> None:
    out = await kg_expand_mod.kg_expand_node({"query": "옛가상부 업무 알려줘"})
    assert out == {
        "search_query": "옛가상부 업무 알려줘\n관련 용어: 가상부",
        "kg_block": (
            "## 용어 메모\n- 옛가상부: 가상부의 옛 이름 (2098-1~2098-2)\n"
            "문서에 적힌 이름을 다른 이름으로 바꿔 쓰지 않는다."
        ),
    }


async def test_question_without_listed_words_clears_both(loads: list[int]) -> None:
    assert await kg_expand_mod.kg_expand_node({"query": "차 우리는 법"}) == _CLEARED


async def test_words_come_from_the_question_and_extend_the_full_query(
    loads: list[int],
) -> None:
    # Attachment text (예공) never adds words; the search text keeps the attachment.
    # 첨부 본문(예공)은 단어를 더하지 않는다. 검색 문장은 첨부를 그대로 담는다.
    query = "옛가상부 질문\n<attachment>예공 사진</attachment>"
    out = await kg_expand_mod.kg_expand_node({"query": query, "question": "옛가상부 질문"})
    assert out["search_query"] == f"{query}\n관련 용어: 가상부"


async def test_disabled_graph_clears_without_loading(
    loads: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "kg_enabled", False)
    assert await kg_expand_mod.kg_expand_node({"query": "옛가상부 업무"}) == _CLEARED
    assert loads == []


async def test_database_error_clears_and_never_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken() -> list[OtherNameLink] | None:
        raise OSError("connection refused")

    monkeypatch.setattr(settings, "kg_enabled", True)
    monkeypatch.setattr(kg_expand_mod, "load_links", broken)
    assert await kg_expand_mod.kg_expand_node({"query": "옛가상부 업무"}) == _CLEARED


async def test_never_loaded_graph_clears_even_for_aliases(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def empty() -> list[OtherNameLink] | None:
        return None

    monkeypatch.setattr(settings, "kg_enabled", True)
    monkeypatch.setattr(kg_expand_mod, "load_links", empty)
    monkeypatch.setattr(kg_expand_mod, "get_terms", lambda: _TERMS)
    assert await kg_expand_mod.kg_expand_node({"query": "예공 열쇠"}) == _CLEARED


def test_prepend_kg_block_mirrors_prepend_fx_block() -> None:
    assert kg_expand_mod.prepend_kg_block("자료:\n본문", None) == "자료:\n본문"
    assert kg_expand_mod.prepend_kg_block("자료:\n본문", "## 용어 메모") == (
        "## 용어 메모\n\n자료:\n본문"
    )


@pytest.fixture
def sqlite_url(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[str]:
    url = f"sqlite+aiosqlite:///{tmp_path / 'kg.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    kg_expand_mod._engine.cache_clear()
    yield url
    kg_expand_mod._engine.cache_clear()


async def test_load_links_reads_approved_other_names(sqlite_url: str) -> None:
    engine = create_async_engine(sqlite_url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    assert await kg_expand_mod.load_links() is None
    seeds = parse_seeds(
        {
            "roles": ["가상부"],
            "other_names": [
                {"word": "옛가상부", "of": "가상부", "relation": "former", "from": "2098-1"}
            ],
        },
        known_words=frozenset(),
    )
    async with async_sessionmaker(engine, expire_on_commit=False)() as session, session.begin():
        await apply_plan(session, plan_graph(parse_terms({}), seeds, []))
    await engine.dispose()
    assert await kg_expand_mod.load_links() == [
        OtherNameLink("옛가상부", "가상부", "former", start="2098-1")
    ]
