"""Graph reads used by the search step. Made-up words, in-memory SQLite.

검색 단계가 쓰는 그래프 읽기. 지어낸 단어, 인메모리 SQLite.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.db.models import KgEdge
from api.app.ingest.terms import parse_terms
from api.app.kg import store
from api.app.kg.build import apply_plan, plan_graph
from api.app.kg.seeds import parse_seeds

_TERMS = parse_terms({"keep": ["가상부"]})
_SEEDS = parse_seeds(
    {
        "roles": ["가상부", "예시단"],
        "events": ["예시행사"],
        "other_names": [
            {"word": "옛가상부", "of": "가상부", "relation": "former", "from": "2098-1"},
            {"word": "예시단", "of": "가상부", "relation": "parallel", "note": "같이 쓰인다."},
        ],
    },
    known_words=_TERMS.words(),
)


async def test_has_nodes_is_false_until_the_graph_is_loaded(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    async with factory() as session:
        assert await store.has_nodes(session) is False
    async with factory() as session, session.begin():
        await apply_plan(session, plan_graph(_TERMS, _SEEDS, []))
    async with factory() as session:
        assert await store.has_nodes(session) is True


async def test_other_name_rows_are_approved_edges_with_their_attrs(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    async with factory() as session, session.begin():
        await apply_plan(session, plan_graph(_TERMS, _SEEDS, []))
        nodes = await store.load_nodes(session)
        # A phase-2 suggestion waits for owner approval and must not reach search.
        # 2단계 제안은 운하 승인 전이라 검색에 닿으면 안 된다.
        session.add(
            KgEdge(
                src_id=nodes[("event", "예시행사")].id,
                dst_id=nodes[("role", "가상부")].id,
                kind="other_name",
                attrs={"relation": "parallel"},
                source="model",
                status="suggested",
            )
        )
    async with factory() as session:
        rows = await store.other_name_rows(session)
    assert rows == [
        ("예시단", "가상부", {"relation": "parallel", "note": "같이 쓰인다."}),
        ("옛가상부", "가상부", {"relation": "former", "from": "2098-1"}),
    ]
