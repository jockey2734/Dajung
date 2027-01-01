"""Answer turns run on their own, so a dropped connection loses nothing.

답변 턴은 연결과 따로 돌아서, 연결이 끊겨도 잃는 것이 없다.
"""

from __future__ import annotations

import asyncio
import dataclasses
import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.security import hash_password
from api.app.db.models import ChatSession, Message, RetrievalEvent, User
from api.app.jobs import answer_turn
from api.tests.conftest import ApiHarness

_HAPPY: tuple[dict[str, Any], ...] = (
    {"router": {"route": "knowledge_query", "retries": 0}},
    {"rerank": {"reranked": [], "route_after": "generate"}},
    {"generate": {"answer": "개완은 이렇게 씁니다 [1].", "model_used": "qwen3.5:9b"}},
    {"cite": {"answer": "개완은 이렇게 씁니다 [1].", "citations": [{"marker": 1}]}},
)


@pytest.fixture(autouse=True)
def _no_title_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_title(question: str) -> str:
        return ""

    monkeypatch.setattr(answer_turn, "_auto_title", fake_title)


class FakeGraph:
    def __init__(self, *updates: dict[str, Any]) -> None:
        self._updates = updates

    async def astream(
        self, state: Any, config: Any, stream_mode: str
    ) -> AsyncIterator[dict[str, Any]]:
        for update in self._updates:
            yield update


async def _seed_turn(factory: async_sessionmaker[AsyncSession]) -> answer_turn.Turn:
    """A session whose question was saved with an empty answer row still being written.

    질문이 저장되고 빈 답변 행이 작성 중인 세션.
    """
    async with factory() as session:
        user = User(
            email="staff@test.local",
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role="staff",
            status="active",
            profile={},
        )
        session.add(user)
        await session.flush()
        chat = ChatSession(user_id=user.id, title="합성", status="active", meta={})
        session.add(chat)
        await session.flush()
        session.add(
            Message(session_id=chat.id, user_id=user.id, role="user", content="q", sequence_no=1)
        )
        answer = Message(
            session_id=chat.id,
            user_id=None,
            role="assistant",
            content="",
            sequence_no=2,
            status="streaming",
            meta={"route": "auto", "stage": "routing"},
        )
        session.add(answer)
        chat.message_count = 2
        await session.commit()
        return answer_turn.Turn(
            session_id=chat.id,
            message_id=answer.id,
            user_id=user.id,
            question="q",
            route="auto",
            is_new=False,
            state={"query": "q", "question": "q"},
        )


async def _row(factory: async_sessionmaker[AsyncSession], message_id: uuid.UUID) -> Message:
    async with factory() as session:
        row = await session.get(Message, message_id)
        assert row is not None
        return row


async def _drain(feed: answer_turn.Feed) -> list[str]:
    kinds: list[str] = []
    while (event := await feed.get()) is not None:
        kinds.append(event["event"])
    return kinds


async def test_answer_is_saved_when_no_one_reads_the_stream(api_harness: ApiHarness) -> None:
    # A refresh drops the connection; the answer must still be written and saved.
    # 새로고침하면 연결이 끊긴다. 그래도 답은 끝까지 쓰여 저장돼야 한다.
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    answer_turn.start_turn(turn, FakeGraph(*_HAPPY), factory)
    await answer_turn.wait_for_turns()

    row = await _row(factory, turn.message_id)
    assert row.status == "completed"
    assert row.content == "개완은 이렇게 씁니다 [1]."
    assert row.meta["route"] == "knowledge_query"
    assert row.meta["citations"] == [{"marker": 1}]
    assert "stage" not in row.meta


async def test_stage_is_saved_on_the_answer_row_as_it_moves(api_harness: ApiHarness) -> None:
    # After a refresh the page reads the stage from the row to show its progress steps.
    # 새로고침 뒤 화면은 행의 단계를 읽어 진행 단계를 보여 준다.
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    seen: list[tuple[str, str | None]] = []

    async def probe() -> None:
        row = await _row(factory, turn.message_id)
        seen.append((row.status, row.meta.get("stage")))

    class ProbingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            for update in _HAPPY[:3]:
                await probe()
                yield update

    feed = answer_turn.start_turn(turn, ProbingGraph(), factory)
    kinds = await _drain(feed)
    assert seen == [
        ("streaming", "routing"),
        ("streaming", "retrieving"),
        ("streaming", "generating"),
    ]
    assert kinds[0] == "status" and kinds[-1] == "done"


async def test_graph_error_marks_the_answer_row_failed(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)

    class ExplodingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            raise RuntimeError("model exploded")
            yield {}

    feed = answer_turn.start_turn(turn, ExplodingGraph(), factory)
    assert (await _drain(feed))[-1] == "error"
    row = await _row(factory, turn.message_id)
    assert row.status == "failed"
    assert row.error_code == "llm_down"
    async with factory() as session:
        chat = await session.get(ChatSession, turn.session_id)
        assert chat is not None and chat.message_count == 2


async def test_cancelled_turn_leaves_the_row_for_startup_cleanup(
    api_harness: ApiHarness,
) -> None:
    # A server restart cancels running turns; the next start marks them failed.
    # 서버가 재시작되면 돌던 턴이 취소되고, 다음 시작 때 실패로 표시한다.
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    release = asyncio.Event()

    class HangingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            await release.wait()
            yield {}

    feed = answer_turn.start_turn(turn, HangingGraph(), factory)
    assert (await feed.get()) is not None
    await answer_turn.cancel_turns()
    assert (await _row(factory, turn.message_id)).status == "streaming"

    assert await answer_turn.fail_unfinished_answers(factory) == 1
    row = await _row(factory, turn.message_id)
    assert row.status == "failed"
    assert row.error_code == "interrupted"
    assert await answer_turn.fail_unfinished_answers(factory) == 0


async def test_server_start_and_stop_clean_up_answer_turns(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Start: rows left "streaming" by the last process are failed. Stop: running
    # turns are cancelled instead of being destroyed mid-write.
    # 시작: 지난 프로세스가 남긴 "streaming" 행을 실패로. 종료: 돌던 턴을 쓰는 도중
    # 버려지게 두지 않고 취소한다.
    from fastapi import FastAPI

    from api.app import main
    from api.app.core.config import settings

    calls: list[str] = []

    class Scheduler:
        def start(self) -> None:
            calls.append("scheduler")

        def shutdown(self, wait: bool) -> None:
            calls.append("scheduler-stop")

    async def fake_fail(factory: Any) -> int:
        calls.append("fail-unfinished")
        return 0

    async def fake_cancel() -> None:
        calls.append("cancel-turns")

    monkeypatch.setattr(main, "create_memory_scheduler", Scheduler)
    monkeypatch.setattr(main, "fail_unfinished_answers", fake_fail)
    monkeypatch.setattr(main, "cancel_turns", fake_cancel)
    monkeypatch.setattr(settings, "database_url", "sqlite+aiosqlite://")
    async with main.lifespan(FastAPI()):
        assert calls == ["scheduler", "fail-unfinished"]
    assert calls[2:] == ["cancel-turns", "scheduler-stop"]


async def test_first_answer_titles_the_session(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, factory, _ = api_harness

    async def fake_title(question: str) -> str:
        return "개완 쓰는 법"

    monkeypatch.setattr(answer_turn, "_auto_title", fake_title)
    turn = dataclasses.replace(await _seed_turn(factory), is_new=True)
    answer_turn.start_turn(turn, FakeGraph(*_HAPPY), factory)
    await answer_turn.wait_for_turns()
    async with factory() as session:
        chat = await session.get(ChatSession, turn.session_id)
        assert chat is not None and chat.title == "개완 쓰는 법"
        assert chat.last_message_at is not None


async def test_auto_title_keeps_a_name_the_user_gave_while_answering(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The user renames the chat while the title is being made; their name wins.
    # 제목을 만드는 동안 사용자가 이름을 바꾸면 사용자 이름이 남는다.
    _, factory, _ = api_harness
    turn = dataclasses.replace(await _seed_turn(factory), is_new=True)

    async def rename_then_title(question: str) -> str:
        async with factory() as session:
            chat = await session.get(ChatSession, turn.session_id)
            assert chat is not None
            chat.title = "내가 지은 이름"
            chat.meta = {**chat.meta, "title_by": "user"}
            await session.commit()
        return "개완 쓰는 법"

    monkeypatch.setattr(answer_turn, "_auto_title", rename_then_title)
    answer_turn.start_turn(turn, FakeGraph(*_HAPPY), factory)
    await answer_turn.wait_for_turns()
    async with factory() as session:
        chat = await session.get(ChatSession, turn.session_id)
        assert chat is not None and chat.title == "내가 지은 이름"
        row = await session.get(Message, turn.message_id)
        assert row is not None and row.status == "completed"


async def test_a_file_list_answer_is_streamed_and_saved(api_harness: ApiHarness) -> None:
    # The file_list node writes the answer itself; no rerank or generate runs (plan J).
    # file_list 노드가 답을 직접 쓴다. 리랭크·생성은 돌지 않는다 (계획 J).
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    answer = "예산 관련 파일은 1개입니다. 최근 학기부터 적었습니다.\n\n1. 가상.xlsx (2025-1) [1]"
    source = {"payload": {"doc_id": "b1", "source_file": "가상.xlsx"}, "rerank_score": None}
    graph = FakeGraph(
        {"router": {"route": "knowledge_query", "retries": 0}},
        {
            "file_list": {
                "file_list_hit": True,
                "answer": answer,
                "model_used": "none",
                "reranked": [source],
            }
        },
        {"cite": {"answer": answer, "citations": [{"marker": 1}]}},
    )
    feed = answer_turn.start_turn(turn, graph, factory)
    kinds = await _drain(feed)
    assert "token" in kinds
    row = await _row(factory, turn.message_id)
    assert row.status == "completed"
    assert row.content == answer
    assert row.meta["citations"] == [{"marker": 1}]


async def test_a_file_list_miss_streams_nothing(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    graph = FakeGraph(_HAPPY[0], {"file_list": {"file_list_hit": False}}, *_HAPPY[1:])
    answer_turn.start_turn(turn, graph, factory)
    await answer_turn.wait_for_turns()
    row = await _row(factory, turn.message_id)
    assert row.content == "개완은 이렇게 씁니다 [1]."


async def _stages(feed: answer_turn.Feed) -> list[str]:
    stages: list[str] = []
    while (event := await feed.get()) is not None:
        if event["event"] == "status":
            stages.append(str(json.loads(event["data"])["stage"]))
    return stages


async def _retrieval_count(factory: async_sessionmaker[AsyncSession]) -> int:
    async with factory() as session:
        return len((await session.execute(select(RetrievalEvent))).scalars().all())


async def test_a_chat_turn_is_not_told_that_material_is_being_searched(
    api_harness: ApiHarness,
) -> None:
    # 운하 2027-01-02: a message the router places as chat does not search, so the
    # "자료를 검색하고 있어요" step is not sent and no search record is left.
    # 운하 2027-01-02: 라우터가 대화로 분류한 메시지는 검색하지 않는다. 그래서 "자료를
    # 검색하고 있어요" 단계를 보내지 않고 검색 기록도 남기지 않는다.
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    graph = FakeGraph(
        {"router": {"route": "chat", "retries": 0}},
        {"plain_generate": {"answer": "안녕하세요.", "model_used": "qwen3.5:9b", "citations": []}},
    )
    stages = await _stages(answer_turn.start_turn(turn, graph, factory))

    assert stages[0] == "routing"
    assert "retrieving" not in stages
    row = await _row(factory, turn.message_id)
    assert row.status == "completed"
    assert row.content == "안녕하세요."
    assert row.meta["route"] == "chat"
    assert await _retrieval_count(factory) == 0


async def test_a_searching_turn_still_gets_the_search_step_and_record(
    api_harness: ApiHarness,
) -> None:
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    stages = await _stages(answer_turn.start_turn(turn, FakeGraph(*_HAPPY), factory))

    assert stages[:2] == ["routing", "retrieving"]
    assert await _retrieval_count(factory) == 1


async def _status_lines(feed: answer_turn.Feed) -> list[tuple[str, str]]:
    lines: list[tuple[str, str]] = []
    while (event := await feed.get()) is not None:
        if event["event"] == "status":
            data = json.loads(event["data"])
            lines.append((str(data["stage"]), str(data["label"])))
    return lines


async def test_a_web_turn_says_it_is_searching_the_web_and_leaves_no_search_record(
    api_harness: ApiHarness,
) -> None:
    # 운하 2027-01-02: "웹 검색 중..." while the web is searched. The row keeps the line
    # too, so a page opened mid-answer shows the same words.
    # 운하 2027-01-02: 웹을 검색하는 동안 "웹 검색 중...". 행에도 그 문구를 남겨서, 답하는
    # 도중에 연 화면이 같은 말을 보인다.
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    seen: list[tuple[Any, Any]] = []

    async def probe() -> None:
        row = await _row(factory, turn.message_id)
        seen.append((row.meta.get("stage"), row.meta.get("stage_label")))

    class ProbingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            yield {"router": {"route": "web_query", "retries": 0}}
            await probe()
            yield {"web_search": {"web_outcome": "found", "web_material": []}}
            await probe()
            yield {"web_generate": {"answer": "웹 답", "model_used": "none", "citations": []}}

    lines = await _status_lines(answer_turn.start_turn(turn, ProbingGraph(), factory))

    assert lines == [
        ("routing", "질문을 분류하고 있어요"),
        ("retrieving", "웹 검색 중..."),
        ("generating", "답변을 정리하고 있어요"),
    ]
    assert seen == [("retrieving", "웹 검색 중..."), ("generating", None)]
    row = await _row(factory, turn.message_id)
    assert row.meta["route"] == "web_query"
    assert "stage" not in row.meta and "stage_label" not in row.meta
    assert await _retrieval_count(factory) == 0


@pytest.mark.parametrize("outcome", ["none", "failed", None])
async def test_a_web_turn_without_found_material_has_no_writing_step(
    api_harness: ApiHarness, outcome: str | None
) -> None:
    # "none" and "failed" are said at once; None is Anthropic's search, still searching.
    # "없음"과 "실패"는 바로 말한다. None은 Anthropic의 검색이며 아직 검색 중이다.
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    graph = FakeGraph(
        {"router": {"route": "web_query", "retries": 0}},
        {"web_search": {"web_outcome": outcome, "web_material": []}},
        {"web_generate": {"answer": "웹 답", "model_used": "none", "citations": []}},
    )
    stages = await _stages(answer_turn.start_turn(turn, graph, factory))
    assert stages == ["routing", "retrieving"]


async def test_a_create_request_keeps_its_own_line_on_the_row(api_harness: ApiHarness) -> None:
    _, factory, _ = api_harness
    turn = await _seed_turn(factory)
    await answer_turn._set_stage(factory, turn.message_id, "generating", answer_turn.CREATING_LABEL)
    row = await _row(factory, turn.message_id)
    assert row.meta["stage_label"] == answer_turn.CREATING_LABEL
    # The next stage without its own line drops the old one.
    # 자기 문구가 없는 다음 단계는 앞 문구를 지운다.
    await answer_turn._set_stage(factory, turn.message_id, "generating")
    row = await _row(factory, turn.message_id)
    assert (row.meta["stage"], row.meta.get("stage_label")) == ("generating", None)
    assert row.meta["route"] == "auto"
