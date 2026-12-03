"""Document-graph planning, writing and rebuilding. Made-up words, in-memory SQLite.

문서 그래프 계획·쓰기·재구성. 지어낸 단어, 인메모리 SQLite.
"""

from __future__ import annotations

import asyncio
from collections import Counter
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from api.app.core.config import settings
from api.app.db.base import Base
from api.app.ingest.terms import parse_terms
from api.app.kg import build
from api.app.kg.build import DocumentInfo, EdgeSpec, GraphPlan, NodeSpec, apply_plan, plan_graph
from api.app.kg.seeds import parse_seeds

_TERMS = parse_terms({"unify": {"예시공간": ["예공"]}, "keep": ["가상부", "예시행사"]})
_SEEDS = parse_seeds(
    {
        "roles": ["가상부", "예시단"],
        "events": ["예시행사"],
        "other_names": [
            {"word": "옛가상부", "of": "가상부", "relation": "former", "from": "2098-1"},
            {"word": "예시단", "of": "가상부", "relation": "parallel", "note": "같이 쓰인다."},
        ],
        "series": [
            {
                "name": "예시규칙",
                "history": True,
                "files": ["규칙/2098.pdf", "./규칙/2099.pdf", "규칙/없음.pdf"],
            }
        ],
    },
    known_words=_TERMS.words(),
)
_DOCS = [
    DocumentInfo("규칙/2098.pdf", "doc-a", "2098.pdf", "운영/회칙", "2098-1"),
    DocumentInfo("규칙/2099.pdf", "doc-b", "2099.pdf", "운영/회칙", None),
    DocumentInfo("기타/메모.md", "doc-c", "메모.md", "", None),
]


def _kinds(plan: GraphPlan) -> dict[str, str]:
    return {node.key: node.kind for node in plan.nodes if node.kind != "document"}


# --- plan_graph (pure) ---


def test_term_words_are_names_and_seed_kinds_win() -> None:
    kinds = _kinds(plan_graph(_TERMS, _SEEDS, []))
    assert kinds["예시공간"] == "name"
    assert kinds["가상부"] == "role"
    assert kinds["예시행사"] == "event"


def test_other_names_become_edges_and_unlisted_words_take_the_target_kind() -> None:
    plan = plan_graph(_TERMS, _SEEDS, [])
    assert _kinds(plan)["옛가상부"] == "role"
    other = [edge for edge in plan.edges if edge.kind == "other_name"]
    assert other == [
        EdgeSpec(
            ("role", "옛가상부"),
            ("role", "가상부"),
            "other_name",
            "seed",
            {"relation": "former", "from": "2098-1"},
        ),
        EdgeSpec(
            ("role", "예시단"),
            ("role", "가상부"),
            "other_name",
            "seed",
            {"relation": "parallel", "note": "같이 쓰인다."},
        ),
    ]


def test_documents_become_code_nodes_with_category_and_semester() -> None:
    plan = plan_graph(_TERMS, None, _DOCS)
    docs = {node.key: node for node in plan.nodes if node.kind == "document"}
    assert docs["doc-a"] == NodeSpec(
        "document", "doc-a", "2098.pdf", "code", {"category": "운영/회칙", "semester": "2098-1"}
    )
    assert len(docs) == 3


def test_series_link_files_in_order_and_count_missing_ones() -> None:
    plan = plan_graph(_TERMS, _SEEDS, _DOCS)
    in_series = [edge for edge in plan.edges if edge.kind == "in_series"]
    assert [(edge.src, edge.attrs["position"]) for edge in in_series] == [
        (("document", "doc-a"), 1),
        (("document", "doc-b"), 2),
    ]
    assert plan.missing_series_files == 1
    series = [node for node in plan.nodes if node.kind == "series"]
    assert series == [NodeSpec("series", "예시규칙", "예시규칙", "seed", {"history": True})]


def test_without_seeds_only_term_words_and_documents() -> None:
    plan = plan_graph(_TERMS, None, _DOCS)
    assert Counter(node.kind for node in plan.nodes) == {"name": 3, "document": 3}
    assert plan.edges == []


def test_example_seeds_file_plans_cleanly() -> None:
    from api.app.kg.seeds import load_seeds

    seeds = load_seeds(Path("prompts/seeds.example.yaml"))
    plan = plan_graph(parse_terms({}), seeds, [])
    assert plan.missing_series_files == 2
    assert Counter(edge.kind for edge in plan.edges) == {"other_name": 2}


# --- apply_plan / rebuild (in-memory SQLite) ---


def _enforce_foreign_keys(engine: AsyncEngine) -> None:
    # SQLite ignores foreign keys unless asked; Postgres always enforces them, and an
    # edge written before its node passed here but failed there (2026-12-03).
    # SQLite는 요청하지 않으면 외래키를 무시한다. Postgres는 항상 검사하며, 노드보다
    # 먼저 쓴 엣지가 여기선 통과하고 거기선 실패했다 (2026-12-03).
    @event.listens_for(engine.sync_engine, "connect")
    def _on(dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


@pytest.fixture
async def factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine("sqlite+aiosqlite://")
    _enforce_foreign_keys(engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


async def _apply(factory: async_sessionmaker[AsyncSession], plan: GraphPlan) -> dict[str, int]:
    async with factory() as session, session.begin():
        counts = await apply_plan(session, plan)
    return {
        **{f"n:{k}": v for k, v in counts.nodes.items()},
        **{f"e:{k}": v for k, v in counts.edges.items()},
    }


async def _ids(factory: async_sessionmaker[AsyncSession]) -> dict[tuple[str, str], object]:
    from api.app.kg import store

    async with factory() as session:
        return {key: node.id for key, node in (await store.load_nodes(session)).items()}


async def test_apply_is_idempotent_and_keeps_node_ids(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    plan = plan_graph(_TERMS, _SEEDS, _DOCS)
    first = await _apply(factory, plan)
    ids = await _ids(factory)
    assert await _apply(factory, plan) == first
    assert await _ids(factory) == ids
    assert first == {
        "n:name": 1,
        "n:role": 3,
        "n:event": 1,
        "n:document": 3,
        "n:series": 1,
        "e:other_name": 2,
        "e:in_series": 2,
    }


async def test_documents_gone_from_the_manifest_lose_their_nodes_and_edges(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    await _apply(factory, plan_graph(_TERMS, _SEEDS, _DOCS))
    after = await _apply(factory, plan_graph(_TERMS, _SEEDS, _DOCS[1:]))
    assert after["n:document"] == 2
    assert after["e:in_series"] == 1


async def test_model_rows_are_left_alone(factory: async_sessionmaker[AsyncSession]) -> None:
    from api.app.db.models import KgNode

    async with factory() as session, session.begin():
        session.add(
            KgNode(
                kind="item", key="예시찻잎", label="예시찻잎", source="model", status="suggested"
            )
        )
    after = await _apply(factory, plan_graph(_TERMS, _SEEDS, _DOCS))
    assert after["n:item"] == 1


async def test_a_failing_apply_leaves_the_previous_graph(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    before = await _apply(factory, plan_graph(_TERMS, _SEEDS, _DOCS))
    broken = GraphPlan(
        [NodeSpec("name", "새단어", "새단어", "seed")],
        [EdgeSpec(("name", "새단어"), ("name", "없는단어"), "other_name", "seed")],
        0,
    )
    with pytest.raises(KeyError):
        await _apply(factory, broken)
    async with factory() as session:
        from api.app.kg import store

        counts = await store.counts(session)
    assert sum(counts.nodes.values()) == sum(v for k, v in before.items() if k.startswith("n:"))


def _write_inputs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Made-up manifest, inventory CSV and seeds under tmp_path; settings point at them.

    tmp_path 아래에 지어낸 매니페스트·목록 CSV·seeds를 쓰고 설정이 그쪽을 보게 한다.
    """
    import json

    data = tmp_path / "data"
    (data / "규칙").mkdir(parents=True)
    keys = [str(data / "규칙" / "2098.pdf"), str(data / "규칙" / "2099.pdf")]
    (tmp_path / "manifest.json").write_text(json.dumps(dict.fromkeys(keys, "h")), encoding="utf-8")
    (tmp_path / "inv.csv").write_text(
        "상대경로,카테고리,학기\n규칙/2098.pdf,운영/회칙,2098-1\n규칙/2099.pdf,운영/회칙,2099-1\n",
        encoding="utf-8",
    )
    (tmp_path / "seeds.yaml").write_text(
        "roles: [가상부]\nseries:\n  - name: 예시규칙\n    history: true\n"
        "    files: [규칙/2098.pdf, 규칙/2099.pdf, 규칙/없음.pdf]\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(settings, "data_dir", data)
    monkeypatch.setattr(settings, "manifest_path", tmp_path / "manifest.json")
    monkeypatch.setattr(settings, "csv_path", tmp_path / "inv.csv")
    monkeypatch.setattr(settings, "kg_seeds_path", tmp_path / "seeds.yaml")
    monkeypatch.setattr(build, "get_terms", lambda: _TERMS)


async def test_rebuild_reads_manifest_inventory_and_seeds(
    factory: async_sessionmaker[AsyncSession], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write_inputs(tmp_path, monkeypatch)
    async with factory() as session:
        report = await build.rebuild(session)
    assert report.seeds_found is True
    assert report.missing_series_files == 1
    assert report.counts.nodes["document"] == 2
    assert report.counts.edges == {"in_series": 2}
    assert "series files not indexed: 1" in report.summary()


def test_rebuild_sync_uses_its_own_engine(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Sync callers (ingest, document delete) run outside the app's event loop.
    # 동기 호출부(ingest·문서 삭제)는 앱 이벤트 루프 밖에서 돈다.
    _write_inputs(tmp_path, monkeypatch)
    url = f"sqlite+aiosqlite:///{tmp_path / 'graph.db'}"
    monkeypatch.setattr(settings, "database_url", url)

    async def create() -> None:
        engine = create_async_engine(url)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(create())
    assert build.rebuild_sync().counts.nodes["document"] == 2


def test_refresh_after_change_is_off_when_kg_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    def never() -> object:
        raise AssertionError("must not rebuild")

    monkeypatch.setattr(build, "rebuild_sync", never)
    assert build.refresh_after_change() == "skipped (kg disabled)"


def test_refresh_after_change_never_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken() -> object:
        raise ConnectionError("db down")

    monkeypatch.setattr(settings, "kg_enabled", True)
    monkeypatch.setattr(build, "rebuild_sync", broken)
    assert build.refresh_after_change() == "failed (ConnectionError) — previous graph kept"


def test_preview_shows_planned_counts_without_a_database(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write_inputs(tmp_path, monkeypatch)
    out = build.preview()
    assert "planned nodes: {'document': 2, 'name': 2, 'role': 1, 'series': 1}" in out
    assert "planned edges: {'in_series': 2}" in out
    assert "series files not indexed: 1" in out
