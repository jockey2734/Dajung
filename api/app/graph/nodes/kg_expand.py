"""Other-name search words and term notes before retrieval (ADR-031, design §9.1).

검색 전 다른 이름 검색어·용어 메모 (ADR-031, 설계 §9.1).
Reads only the user's question (never attachments) and never rewrites it: extra words
go to `search_query`, notes to `kg_block`. Off, never-loaded graph or any error →
both None and the turn runs exactly as before.
사용자 질문만 읽고(첨부는 보지 않음) 질문을 고치지 않는다: 추가 단어는
`search_query`, 메모는 `kg_block`으로 간다. 꺼짐·적재 안 된 그래프·어떤 오류든 →
둘 다 None이고 턴은 전과 똑같이 돈다.
"""

from __future__ import annotations

import functools
from typing import Any

from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.graph.state import State
from api.app.ingest.terms import get_terms
from api.app.kg.expand import OtherNameLink, expand

log = get_logger(__name__)


def _cleared() -> dict[str, Any]:
    return {"search_query": None, "kg_block": None}


@functools.cache
def _engine() -> AsyncEngine:
    # NullPool: no connection outlives its event loop. The CLI and eval scripts call
    # asyncio.run once per question; a pooled connection from an earlier loop fails.
    # NullPool: 연결이 이벤트 루프보다 오래 살지 않는다. CLI·평가 스크립트는 질문마다
    # asyncio.run을 부르고, 이전 루프의 풀 연결은 실패한다.
    return create_async_engine(settings.database_url, poolclass=NullPool)


async def load_links() -> list[OtherNameLink] | None:
    """Approved other-name edges, or None when the graph was never loaded.

    승인된 다른 이름 엣지. 그래프를 한 번도 적재하지 않았으면 None.
    """
    # Imported here so building the graph never depends on a parseable database URL.
    # 그래프 조립이 DB URL 파싱에 의존하지 않도록 여기서 import한다.
    from api.app.kg import store

    async with async_sessionmaker(_engine(), expire_on_commit=False)() as session:
        if not await store.has_nodes(session):
            return None
        return [OtherNameLink.from_row(*row) for row in await store.other_name_rows(session)]


def prepend_kg_block(text: str, kg_block: str | None) -> str:
    """Prepend the optional term-note block ahead of the 자료 material.

    선택적 용어 메모 블록을 자료 앞에 붙인다 (prepend_fx_block과 같은 형태).
    """
    return f"{kg_block}\n\n{text}" if kg_block else text


async def kg_expand_node(state: State) -> dict[str, Any]:
    """Add other-name search words and term notes; never block the turn.

    다른 이름 검색어와 용어 메모를 더한다. 턴을 막지 않는다.
    """
    assert "query" in state
    # Explicit None on every path: the checkpointer keeps State across turns, so an
    # omitted key would carry the previous turn's words into this search.
    # 모든 경로에서 명시적 None: 체크포인터가 턴 간 State를 보존하므로 키를 빼면
    # 직전 턴의 단어가 이번 검색에 딸려 들어간다.
    if not settings.kg_enabled:
        return _cleared()
    try:
        links = await load_links()
        if links is None:
            return _cleared()
        question = state.get("question", state["query"])
        expansion = expand(question, get_terms(), links, settings.kg_expand_max_terms)
    except Exception as exc:
        log.warning("kg_expand skipped", error=type(exc).__name__)
        return _cleared()
    return {
        "search_query": expansion.search_query(state["query"]),
        "kg_block": expansion.block(),
    }
