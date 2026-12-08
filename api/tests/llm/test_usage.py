"""Per-turn token tally: model calls add their counts to the turn that made them.

턴별 토큰 합계: 모델 호출이 자기를 부른 턴에 토큰 수를 더한다.
"""

from __future__ import annotations

import asyncio
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from api.app.llm import usage


def test_counts_outside_a_turn_are_ignored() -> None:
    # Ingest headers and OCR call the same clients with no turn running.
    # ingest 헤더·OCR도 같은 클라이언트를 부르지만 그때는 턴이 없다.
    usage.record(5, 7)


async def test_calls_made_in_worker_threads_reach_the_tally() -> None:
    tally = usage.start_tally()
    await asyncio.to_thread(usage.record, 100, 20)
    usage.record(10, 2)
    assert (tally.input_tokens, tally.output_tokens) == (110, 22)


async def test_calls_made_inside_langgraph_sync_nodes_reach_the_tally() -> None:
    # Answer nodes are sync functions LangGraph runs in its executor.
    # 답변 노드는 LangGraph가 실행기에서 돌리는 동기 함수다.
    class _State(TypedDict):
        done: bool

    def node(state: _State) -> dict[str, bool]:
        usage.record(3, 4)
        return {"done": True}

    builder = StateGraph(_State)
    builder.add_node("answer", node)
    builder.add_edge(START, "answer")
    builder.add_edge("answer", END)
    graph = builder.compile()

    tally = usage.start_tally()
    async for _ in graph.astream({"done": False}, stream_mode="updates"):
        pass
    assert (tally.input_tokens, tally.output_tokens) == (3, 4)
