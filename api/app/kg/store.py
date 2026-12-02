"""Document-graph table access (ADR-031). Async; callers own the transaction.

문서 그래프 테이블 접근 (ADR-031). 비동기이며 트랜잭션은 호출부가 소유한다.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.db.models import KgEdge, KgNode


@dataclass(frozen=True)
class GraphCounts:
    """Rows per kind, and rows waiting for owner approval.

    kind별 행 수와 운하 승인을 기다리는 행 수.
    """

    nodes: dict[str, int]
    edges: dict[str, int]
    suggested: int


async def load_nodes(session: AsyncSession) -> dict[tuple[str, str], KgNode]:
    """Every node keyed by (kind, key).

    모든 노드를 (kind, key)로 묶어 돌려준다.
    """
    rows = (await session.scalars(select(KgNode))).all()
    return {(node.kind, node.key): node for node in rows}


async def delete_edges_from(session: AsyncSession, sources: Iterable[str]) -> None:
    """Delete every edge written by the given sources.

    주어진 출처가 쓴 엣지를 모두 지운다.
    """
    await session.execute(delete(KgEdge).where(KgEdge.source.in_(list(sources))))


async def delete_nodes(session: AsyncSession, ids: list[uuid.UUID]) -> None:
    """Delete nodes and every edge touching them (edges first — SQLite has no cascade).

    노드와 그 노드에 닿는 엣지를 지운다 (엣지 먼저 — SQLite는 cascade가 없다).
    """
    if not ids:
        return
    await session.execute(delete(KgEdge).where(or_(KgEdge.src_id.in_(ids), KgEdge.dst_id.in_(ids))))
    await session.execute(delete(KgNode).where(KgNode.id.in_(ids)))


async def counts(session: AsyncSession) -> GraphCounts:
    """Rows per kind plus suggested rows — numbers only.

    kind별 행 수와 제안 상태 행 수 — 수치만.
    """
    node_rows = (
        await session.execute(select(KgNode.kind, func.count()).group_by(KgNode.kind))
    ).all()
    edge_rows = (
        await session.execute(select(KgEdge.kind, func.count()).group_by(KgEdge.kind))
    ).all()
    suggested_nodes = await session.scalar(
        select(func.count()).select_from(KgNode).where(KgNode.status == "suggested")
    )
    suggested_edges = await session.scalar(
        select(func.count()).select_from(KgEdge).where(KgEdge.status == "suggested")
    )
    return GraphCounts(
        nodes={str(kind): int(n) for kind, n in node_rows},
        edges={str(kind): int(n) for kind, n in edge_rows},
        suggested=int(suggested_nodes or 0) + int(suggested_edges or 0),
    )
