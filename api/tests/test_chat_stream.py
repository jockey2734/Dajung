"""Chat SSE endpoint over in-memory SQLite with the graph mocked.

그래프를 모킹한 인메모리 SQLite 위의 채팅 SSE 테스트.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.app.core.config import settings
from api.app.core.paid_fallback import PAID_FAILURE, Decision, failure_message
from api.app.core.security import create_access_token, hash_password
from api.app.db.models import ChatSession, Message, ModelRun, RetrievalEvent, User, UserMemory
from api.app.graph.state import Route
from api.app.jobs import answer_turn
from api.app.llm import usage
from api.app.routes import chat as chat_mod
from api.tests.conftest import ApiHarness


@pytest.fixture(autouse=True)
def _qdrant_ok(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: True)


@pytest.fixture(autouse=True)
def _no_title_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_title(question: str) -> str:
        return ""

    monkeypatch.setattr(answer_turn, "_auto_title", fake_title)


async def _seed_user(
    factory: async_sessionmaker[AsyncSession], role: str = "staff"
) -> tuple[User, dict[str, str]]:
    async with factory() as session:
        user = User(
            email=f"{role}@test.local",
            password_hash=hash_password("pw12345678"),
            name="스태프",
            role=role,
            status="active",
            profile={},
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    token = create_access_token(user.id, user.email, user.role)
    return user, {"Authorization": f"Bearer {token}"}


class FakeGraph:
    def __init__(self, *updates: dict[str, Any]) -> None:
        self._updates = updates

    async def astream(
        self, state: Any, config: Any, stream_mode: str
    ) -> AsyncIterator[dict[str, Any]]:
        assert stream_mode == "updates"
        for u in self._updates:
            yield u


def _override_graph(app: Any, *updates: dict[str, Any]) -> None:
    app.dependency_overrides[chat_mod.get_graph] = lambda: FakeGraph(*updates)


def _capture_graph_states(app: Any, *updates: dict[str, Any]) -> list[dict[str, Any]]:
    states: list[dict[str, Any]] = []

    class CapturingGraph(FakeGraph):
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            states.append(dict(state))
            async for update in super().astream(state, config, stream_mode):
                yield update

    app.dependency_overrides[chat_mod.get_graph] = lambda: CapturingGraph(*(updates or _HAPPY))
    return states


async def _seed_chat_session(
    factory: async_sessionmaker[AsyncSession],
    user: User,
    messages: list[dict[str, Any]],
) -> uuid.UUID:
    async with factory() as session:
        chat = ChatSession(user_id=user.id, title="합성 대화", status="active", meta={})
        session.add(chat)
        await session.flush()
        for sequence_no, values in enumerate(messages, start=1):
            role = str(values["role"])
            session.add(
                Message(
                    session_id=chat.id,
                    user_id=user.id if role == "user" else None,
                    role=role,
                    content=str(values["content"]),
                    sequence_no=sequence_no,
                    status=str(values.get("status", "completed")),
                    deleted_at=values.get("deleted_at"),
                    **({"created_at": values["created_at"]} if "created_at" in values else {}),
                )
            )
        chat.message_count = len(messages)
        await session.commit()
        return chat.id


_HAPPY = (
    {"router": {"route": "knowledge_query", "retries": 0}},
    {"rerank": {"reranked": [], "route_after": "generate"}},
    {
        "generate": {
            "answer": "개완은 이렇게 씁니다. 연락처는 010-1234-5678 [1].",
            "model_used": "claude-haiku-4-5",
        }
    },
    {
        "cite": {
            "answer": "개완은 이렇게 씁니다. 연락처는 010-1234-5678 [1].",
            "citations": [{"kind": "doc", "marker": 1}],
        }
    },
)


# Older than settings.chat_turn_stale_s: an answer row that will never finish.
# settings.chat_turn_stale_s보다 오래됨: 끝나지 않을 답변 행.
_STALE = datetime.now(UTC) - timedelta(hours=2)


def _events(sse_text: str) -> list[tuple[str, dict[str, Any]]]:
    """Parse an SSE body into (event, data) pairs.

    SSE 본문을 (event, data) 쌍으로 파싱한다.
    """
    out: list[tuple[str, dict[str, Any]]] = []
    event = ""
    for line in sse_text.splitlines():
        if line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            out.append((event, json.loads(line[6:])))
    return out


async def test_event_sequence_and_persistence(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)

    resp = await client.post("/chat/stream", json={"query": "개완 사용법"}, headers=headers)
    assert resp.status_code == 200
    events = _events(resp.text)
    kinds = [e for e, _ in events]
    # webapp-plan §7 order: session → status* → route → token* → citations → done
    assert kinds[0] == "session" and kinds[-1] == "done"
    assert kinds.index("route") < kinds.index("token") < kinds.index("citations")
    done = next(d for e, d in events if e == "done")
    assert done["remaining"] == settings.daily_chat_limit - 1
    assert "offer" not in done
    streamed_answer = "".join(data["text"] for event, data in events if event == "token")
    assert "010-1234-5678" not in streamed_answer
    assert "[전화]" in streamed_answer
    assert {"stage": "routing", "label": answer_turn._STATUS_LABELS["routing"]} == next(
        d for e, d in events if e == "status"
    )

    session_id = uuid.UUID(events[0][1]["session_id"])
    async with factory() as s:
        chat = await s.get(ChatSession, session_id)
        assert chat is not None
        assert chat.message_count == 2
        rows = (await s.execute(select(Message).order_by(Message.sequence_no))).scalars().all()
        runs = (await s.execute(select(ModelRun))).scalars().all()
        retrievals = (await s.execute(select(RetrievalEvent))).scalars().all()
    assert [r.role for r in rows] == ["user", "assistant"]
    assert "010-1234-5678" not in rows[1].content
    assert "[전화]" in rows[1].content
    assert rows[1].meta["route"] == "knowledge_query"
    assert rows[1].meta["citations"] == [{"kind": "doc", "marker": 1}]
    assert rows[1].status == "completed"
    assert len(runs) == 1 and runs[0].message_id == rows[1].id
    assert len(retrievals) == 1 and retrievals[0].message_id == rows[1].id


async def test_local_model_reply_is_stored_with_the_llama_cpp_provider(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # answer_backend=local: the run row must not claim Anthropic.
    # answer_backend=local: 실행 기록이 Anthropic이라고 적으면 안 된다.
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _override_graph(
        app,
        {"router": {"route": "knowledge_query", "retries": 0}},
        {"rerank": {"reranked": [], "route_after": "generate"}},
        {"generate": {"answer": "답변", "model_used": "gemma-4"}},
    )
    resp = await client.post("/chat/stream", json={"query": "개완 사용법"}, headers=headers)
    assert resp.status_code == 200
    async with factory() as s:
        run = (await s.execute(select(ModelRun))).scalars().one()
    assert (run.model_provider, run.model_name) == ("llama_cpp", "gemma-4")


def _source(rank: int, score: float) -> dict[str, Any]:
    return {"payload": {"doc_id": f"doc-{rank}", "chunk_index": rank}, "rerank_score": score}


async def test_retrieval_log_marks_cited_sources_and_times_the_search(
    api_harness: ApiHarness,
) -> None:
    # Log gaps found 2026-12-08 (eval_report §10): cited was always False and the
    # search time was empty. Search time = router done → last rerank done.
    # 2026-12-08 찾은 로그 공백 (eval_report §10): cited가 늘 False, 검색 시간이 비어
    # 있었다. 검색 시간 = 라우터 끝 → 마지막 리랭크 끝.
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)

    class SlowSearchGraph(FakeGraph):
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            yield {"router": {"route": "knowledge_query", "retries": 0}}
            await asyncio.sleep(0.03)
            sources = [_source(1, 0.9), _source(2, 0.7), _source(3, 0.6)]
            yield {"rerank": {"reranked": sources, "route_after": "generate"}}
            yield {"generate": {"answer": "답 [1] [3]", "model_used": "gemma-4"}}
            yield {
                "cite": {
                    "answer": "답 [1] [3]",
                    "citations": [{"kind": "doc", "marker": 1}, {"kind": "doc", "marker": 3}],
                }
            }

    app.dependency_overrides[chat_mod.get_graph] = lambda: SlowSearchGraph()
    resp = await client.post("/chat/stream", json={"query": "개완 사용법"}, headers=headers)
    assert resp.status_code == 200
    async with factory() as s:
        event = (await s.execute(select(RetrievalEvent))).scalars().one()
    assert [chunk["cited"] for chunk in event.chunks] == [True, False, True]
    assert event.latency_ms is not None and event.latency_ms >= 30


async def test_run_log_records_the_turns_token_counts(api_harness: ApiHarness) -> None:
    # Every model call in the turn adds up: here the answer and one repair call.
    # 턴 안의 모든 모델 호출을 더한다: 여기서는 답과 수리 호출 한 번.
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)

    class CountingGraph(FakeGraph):
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            yield {"router": {"route": "knowledge_query", "retries": 0}}
            yield {"rerank": {"reranked": [], "route_after": "generate"}}
            await asyncio.to_thread(usage.record, 1200, 300)
            usage.record(400, 50)
            yield {"generate": {"answer": "답", "model_used": "gemma-4"}}

    app.dependency_overrides[chat_mod.get_graph] = lambda: CountingGraph()
    resp = await client.post("/chat/stream", json={"query": "개완 사용법"}, headers=headers)
    assert resp.status_code == 200
    async with factory() as s:
        run = (await s.execute(select(ModelRun))).scalars().one()
    assert (run.input_tokens, run.output_tokens, run.total_tokens) == (1600, 350, 1950)


async def test_pii_masked_at_write(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)

    await client.post("/chat/stream", json={"query": "010-1234-5678로 연락 줘"}, headers=headers)
    async with factory() as s:
        row = (await s.execute(select(Message).where(Message.role == "user"))).scalars().one()
    assert "010-1234-5678" not in row.content
    assert "[전화]" in row.content


async def test_continue_existing_session(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)

    first = await client.post("/chat/stream", json={"query": "첫 질문"}, headers=headers)
    session_id = _events(first.text)[0][1]["session_id"]

    second = await client.post(
        "/chat/stream", json={"query": "이어서", "session_id": session_id}, headers=headers
    )
    events = _events(second.text)
    # No `session` event when continuing (webapp-plan §7: 신규일 때만).
    # 이어가기에는 session 이벤트가 없다 (webapp-plan §7: 신규일 때만).
    assert events[0][0] != "session"
    async with factory() as s:
        chat = await s.get(ChatSession, uuid.UUID(session_id))
        assert chat is not None and chat.message_count == 4


async def test_user_memory_added_to_graph_state(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    async with factory() as s:
        s.add(UserMemory(user_id=user.id, content="- 인수인계 문서를 자주 확인함"))
        await s.commit()
    seen_states: list[dict[str, Any]] = []

    class CapturingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            seen_states.append(dict(state))
            yield {"router": {"route": "knowledge_query", "retries": 0}}
            yield {"generate": {"answer": "답변", "model_used": "claude-haiku-4-5"}}
            yield {"cite": {"answer": "답변", "citations": []}}

    app.dependency_overrides[chat_mod.get_graph] = lambda: CapturingGraph()
    resp = await client.post("/chat/stream", json={"query": "질문"}, headers=headers)

    assert resp.status_code == 200
    assert seen_states[0]["user_memory"] == "- 인수인계 문서를 자주 확인함"


async def test_history_window_is_chronological_and_excludes_current_turn(
    api_harness: ApiHarness,
) -> None:
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    session_id = await _seed_chat_session(
        factory,
        user,
        [
            {
                "role": "user" if index % 2 else "assistant",
                "content": f"history-{index:02d}",
            }
            for index in range(1, 12)
        ],
    )
    seen_states = _capture_graph_states(app)

    response = await client.post(
        "/chat/stream",
        json={"query": "current-turn", "session_id": str(session_id)},
        headers=headers,
    )

    assert response.status_code == 200
    assert [item["content"] for item in seen_states[0]["history"]] == [
        f"history-{index:02d}" for index in range(2, 12)
    ]
    assert all(item["content"] != "current-turn" for item in seen_states[0]["history"])


async def test_history_excludes_other_session_deleted_and_incomplete_assistant(
    api_harness: ApiHarness,
) -> None:
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    session_id = await _seed_chat_session(
        factory,
        user,
        [
            {"role": "user", "content": "keep-user-any-status", "status": "failed"},
            {"role": "assistant", "content": "drop-failed", "status": "failed"},
            {"role": "assistant", "content": "keep-completed"},
            {
                "role": "user",
                "content": "drop-deleted",
                "deleted_at": datetime.now(UTC),
            },
            {
                "role": "assistant",
                "content": "drop-streaming",
                "status": "streaming",
                "created_at": _STALE,
            },
        ],
    )
    await _seed_chat_session(factory, user, [{"role": "user", "content": "drop-other"}])
    seen_states = _capture_graph_states(app)

    response = await client.post(
        "/chat/stream",
        json={"query": "follow-up", "session_id": str(session_id)},
        headers=headers,
    )

    assert response.status_code == 200
    assert seen_states[0]["history"] == [
        {"role": "user", "content": "keep-user-any-status"},
        {"role": "assistant", "content": "keep-completed"},
    ]


async def test_new_session_sends_an_empty_history(api_harness: ApiHarness) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    seen_states = _capture_graph_states(app)

    response = await client.post("/chat/stream", json={"query": "first-turn"}, headers=headers)

    assert response.status_code == 200
    # Sent even when empty, so the session's graph checkpoint cannot keep an older one.
    # 비어 있어도 보낸다. 세션의 그래프 체크포인트가 예전 기록을 남기지 못하게.
    assert seen_states[0]["history"] == []
    assert seen_states[0]["forced_route"] is None


async def test_done_remaining_reflects_current_turn(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)
    monkeypatch.setattr(settings, "daily_chat_limit", 3)
    async with factory() as s:
        chat = ChatSession(user_id=user.id, title="이전", status="active", meta={})
        s.add(chat)
        await s.flush()
        s.add(
            Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="이전 질문",
                sequence_no=1,
            )
        )
        await s.commit()

    resp = await client.post("/chat/stream", json={"query": "남은 횟수?"}, headers=headers)
    assert resp.status_code == 200
    done = next(data for event, data in _events(resp.text) if event == "done")
    assert done["remaining"] == 1


@pytest.mark.parametrize("mode", ["rag", "web", "plain"])
async def test_daily_limit_blocks_all_modes(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)
    monkeypatch.setattr(settings, "daily_chat_limit", 1)
    async with factory() as s:
        chat = ChatSession(user_id=user.id, title="이전", status="active", meta={})
        s.add(chat)
        await s.flush()
        s.add(
            Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="이전 질문",
                sequence_no=1,
            )
        )
        await s.commit()

    resp = await client.post("/chat/stream", json={"query": "한도?", "mode": mode}, headers=headers)
    assert resp.status_code == 429
    assert resp.json()["error"]["code"] == "daily_limit"


async def test_daily_limit_message_names_the_account_limit(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # An admin-set number replaces the role default, also in the error text (2026-12-08).
    # 관리자가 정한 숫자가 역할 기본을 대신한다 — 오류 문구에서도 (2026-12-08).
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)
    monkeypatch.setattr(settings, "daily_chat_limit", 20)
    async with factory() as s:
        stored = await s.get(User, user.id)
        assert stored is not None
        stored.daily_limit_override = 1
        chat = ChatSession(user_id=user.id, title="이전", status="active", meta={})
        s.add(chat)
        await s.flush()
        s.add(
            Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="이전 질문",
                sequence_no=1,
            )
        )
        await s.commit()

    resp = await client.post("/chat/stream", json={"query": "한도?"}, headers=headers)
    assert resp.status_code == 429
    assert "(1회)" in resp.json()["error"]["message"]


async def test_owner_has_no_daily_limit(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The owner account asks without a daily cap; done.remaining is null (no counter).
    # owner 계정은 일일 한도 없이 묻는다. done.remaining은 null (횟수 표시 없음).
    client, factory, app = api_harness
    user, headers = await _seed_user(factory, role="owner")
    _override_graph(app, *_HAPPY)
    monkeypatch.setattr(settings, "daily_chat_limit", 1)
    async with factory() as s:
        chat = ChatSession(user_id=user.id, title="이전", status="active", meta={})
        s.add(chat)
        await s.flush()
        s.add(
            Message(
                session_id=chat.id,
                user_id=user.id,
                role="user",
                content="이전 질문",
                sequence_no=1,
            )
        )
        await s.commit()

    resp = await client.post("/chat/stream", json={"query": "한도?"}, headers=headers)
    assert resp.status_code == 200
    done = next(data for event, data in _events(resp.text) if event == "done")
    assert done["remaining"] is None


async def test_foreign_session_404(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)
    resp = await client.post(
        "/chat/stream", json={"query": "q", "session_id": str(uuid.uuid4())}, headers=headers
    )
    assert resp.status_code == 404


async def test_qdrant_down_503(api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    _override_graph(app, *_HAPPY)
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: False)
    resp = await client.post("/chat/stream", json={"query": "q"}, headers=headers)
    assert resp.status_code == 503
    assert resp.json()["error"]["code"] == "qdrant_down"


async def test_offer_web_streams_and_persists_optional_offer(
    api_harness: ApiHarness,
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    offer_message = "문서 검색에 실패했습니다. 웹 검색을 시도해보시겠습니까?"
    _override_graph(
        app,
        {"router": {"route": "knowledge_query", "retries": 0}},
        {"rerank": {"reranked": [], "route_after": "offer_web"}},
        {
            "offer_web": {
                "answer": offer_message,
                "model_used": "none",
                "offer": "web_search",
                "citations": [],
            }
        },
    )

    response = await client.post("/chat/stream", json={"query": "없는 문서"}, headers=headers)

    assert response.status_code == 200
    events = _events(response.text)
    assert "".join(data["text"] for event, data in events if event == "token") == offer_message
    done = next(data for event, data in events if event == "done")
    assert done["offer"] == "web_search"
    async with factory() as session:
        assistant = (
            (await session.execute(select(Message).where(Message.role == "assistant")))
            .scalars()
            .one()
        )
    assert assistant.meta["offer"] == "web_search"
    assert assistant.meta["citations"] == []


async def test_web_mode_bypasses_qdrant_and_emits_web_citations(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: False)
    citations = [{"kind": "web", "title": "공식", "url": "https://example.test"}]
    seen_states = _capture_graph_states(
        app,
        {
            "web_generate": {
                "answer": "(웹 검색 결과 — 동아리 내부 자료 아님)\n공개 답변",
                "model_used": "claude-sonnet-5",
                "citations": citations,
            }
        },
    )

    response = await client.post(
        "/chat/stream",
        json={"query": "원 질문", "mode": "web", "route": "handover"},
        headers=headers,
    )

    assert response.status_code == 200
    # The 웹 검색 button is a picked route; the chat selector's route does not apply.
    # 웹 검색 버튼은 고른 라우트다. 채팅 선택의 라우트는 적용되지 않는다.
    assert "mode" not in seen_states[0]
    assert seen_states[0]["forced_route"] == Route.WEB_QUERY
    assert "route" not in seen_states[0]
    events = _events(response.text)
    assert next(data for event, data in events if event == "citations") == {"citations": citations}
    answer = "".join(data["text"] for event, data in events if event == "token")
    assert answer.startswith("(웹 검색 결과 — 동아리 내부 자료 아님)\n")
    async with factory() as session:
        retrievals = (await session.execute(select(RetrievalEvent))).scalars().all()
        assistant = (
            (await session.execute(select(Message).where(Message.role == "assistant")))
            .scalars()
            .one()
        )
    assert retrievals == []
    assert assistant.meta["citations"] == citations
    assert assistant.meta["route"] == "web_query"


async def test_plain_mode_bypasses_qdrant_without_citations(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: False)
    seen_states = _capture_graph_states(
        app,
        {
            "plain_generate": {
                "answer": "(동아리 자료·웹 근거 없음 — 일반 지식 답변)\n일반 답변",
                "model_used": "claude-sonnet-5",
                "citations": [],
            }
        },
    )

    response = await client.post(
        "/chat/stream", json={"query": "원 질문", "mode": "plain"}, headers=headers
    )

    assert response.status_code == 200
    assert "mode" not in seen_states[0]
    assert seen_states[0]["forced_route"] == Route.CHAT
    events = _events(response.text)
    assert all(event != "citations" for event, _ in events)
    answer = "".join(data["text"] for event, data in events if event == "token")
    assert answer.startswith("(동아리 자료·웹 근거 없음 — 일반 지식 답변)\n")
    async with factory() as session:
        retrievals = (await session.execute(select(RetrievalEvent))).scalars().all()
    assert retrievals == []


async def test_graph_error_logs_failed_turn(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)

    class ExplodingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            raise RuntimeError("anthropic exploded")
            yield {}

    app.dependency_overrides[chat_mod.get_graph] = lambda: ExplodingGraph()
    resp = await client.post("/chat/stream", json={"query": "q"}, headers=headers)
    events = _events(resp.text)
    assert events[-1][0] == "error"
    assert events[-1][1]["error"]["code"] == "llm_down"
    async with factory() as s:
        failed = (
            (await s.execute(select(Message).where(Message.status == "failed"))).scalars().all()
        )
    assert len(failed) == 1 and failed[0].error_code == "llm_down"
    assert failed[0].sequence_no == 2


async def test_requires_auth(api_harness: ApiHarness) -> None:
    client, *_ = api_harness
    assert (await client.post("/chat/stream", json={"query": "q"})).status_code == 401


async def test_answer_row_is_saved_before_the_graph_runs(api_harness: ApiHarness) -> None:
    # The page can show an answer in progress after a refresh only if the row exists.
    # 행이 있어야 새로고침 뒤에도 화면이 작성 중인 답을 보여 줄 수 있다.
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    seen: list[list[tuple[str, str, str]]] = []

    class ProbingGraph(FakeGraph):
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            async with factory() as s:
                rows = (
                    (await s.execute(select(Message).order_by(Message.sequence_no))).scalars().all()
                )
                seen.append([(r.role, r.status, str(r.meta.get("stage"))) for r in rows])
            async for update in super().astream(state, config, stream_mode):
                yield update

    app.dependency_overrides[chat_mod.get_graph] = lambda: ProbingGraph(*_HAPPY)
    resp = await client.post("/chat/stream", json={"query": "개완 사용법"}, headers=headers)
    assert resp.status_code == 200
    assert seen == [[("user", "completed", "None"), ("assistant", "streaming", "routing")]]


async def test_question_while_the_session_is_answering_is_409(api_harness: ApiHarness) -> None:
    # One answer at a time per session: two runs would share one graph thread.
    # 세션마다 답은 한 번에 하나: 두 실행이 그래프 스레드 하나를 같이 쓰게 된다.
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    session_id = await _seed_chat_session(
        factory,
        user,
        [
            {"role": "user", "content": "q"},
            {"role": "assistant", "content": "", "status": "streaming"},
        ],
    )
    _override_graph(app, *_HAPPY)

    resp = await client.post(
        "/chat/stream", json={"query": "또", "session_id": str(session_id)}, headers=headers
    )
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "answer_in_progress"
    async with factory() as s:
        chat = await s.get(ChatSession, session_id)
        assert chat is not None and chat.message_count == 2


async def test_stale_answer_in_progress_does_not_block_the_session(
    api_harness: ApiHarness,
) -> None:
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    session_id = await _seed_chat_session(
        factory,
        user,
        [
            {"role": "user", "content": "q"},
            {"role": "assistant", "content": "", "status": "streaming", "created_at": _STALE},
        ],
    )
    _override_graph(app, *_HAPPY)

    resp = await client.post(
        "/chat/stream", json={"query": "또", "session_id": str(session_id)}, headers=headers
    )
    assert resp.status_code == 200
    async with factory() as s:
        rows = (await s.execute(select(Message).order_by(Message.sequence_no))).scalars().all()
    assert [(r.status, r.error_code) for r in rows] == [
        ("completed", None),
        ("failed", "interrupted"),
        ("completed", None),
        ("completed", None),
    ]


async def test_memory_switched_off_is_not_sent_to_the_answer(
    api_harness: ApiHarness,
) -> None:
    # Owner decision 2026-12-06: off means answers skip it; the weekly job keeps updating.
    # 운하 결정 2026-12-06: 끄면 답변에 안 쓴다. 주간 갱신은 계속된다.
    client, factory, app = api_harness
    user, headers = await _seed_user(factory)
    async with factory() as s:
        s.add(UserMemory(user_id=user.id, content="- 인수인계 문서를 자주 확인함"))
        row = await s.get(User, user.id)
        assert row is not None
        row.memory_enabled = False
        await s.commit()
    seen_states: list[dict[str, Any]] = []

    class CapturingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            seen_states.append(dict(state))
            yield {"router": {"route": "knowledge_query", "retries": 0}}
            yield {"generate": {"answer": "답변", "model_used": "gemma-4"}}
            yield {"cite": {"answer": "답변", "citations": []}}

    app.dependency_overrides[chat_mod.get_graph] = lambda: CapturingGraph()
    resp = await client.post("/chat/stream", json={"query": "질문"}, headers=headers)

    assert resp.status_code == 200
    assert seen_states[0]["user_memory"] is None


class FailingLocalGraph:
    """Fails like the local model when it times out.

    시간 초과될 때의 로컬 모델처럼 실패한다.
    """

    async def astream(
        self, state: Any, config: Any, stream_mode: str
    ) -> AsyncIterator[dict[str, Any]]:
        raise httpx.ReadTimeout("local model timed out")
        yield {}


@pytest.fixture
def local_with_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(settings, "anthropic_api_key", "set-in-env")


async def _ask(
    client: Any, headers: dict[str, str], query: str, session_id: str | None
) -> list[tuple[str, dict[str, Any]]]:
    body: dict[str, Any] = {"query": query}
    if session_id is not None:
        body["session_id"] = session_id
    return _events((await client.post("/chat/stream", json=body, headers=headers)).text)


async def _answers(factory: async_sessionmaker[AsyncSession]) -> list[Message]:
    async with factory() as s:
        rows = await s.execute(
            select(Message).where(Message.role == "assistant").order_by(Message.sequence_no)
        )
        return list(rows.scalars().all())


async def test_two_local_failures_then_the_next_turn_is_paid(
    api_harness: ApiHarness, local_with_key: None
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    app.dependency_overrides[chat_mod.get_graph] = lambda: FailingLocalGraph()

    first = await _ask(client, headers, "q1", None)
    session_id = first[0][1]["session_id"]
    assert first[-1][1]["error"]["message"] == failure_message(
        Decision(backend="local", failures=0, eligible=True)
    )
    second = await _ask(client, headers, "q2", session_id)
    assert second[-1][1]["error"]["message"] == failure_message(
        Decision(backend="local", failures=1, eligible=True)
    )

    states = _capture_graph_states(app, *_HAPPY)
    third = await _ask(client, headers, "q3", session_id)
    fourth = await _ask(client, headers, "q4", session_id)

    assert [s["answer_backend"] for s in states] == ["anthropic", "anthropic"]
    done3 = next(d for e, d in third if e == "done")
    done4 = next(d for e, d in fourth if e == "done")
    # Fixed window: the fourth turn keeps the third turn's end, not a later one.
    # 고정 창: 네 번째 턴은 세 번째 턴의 끝 시각을 그대로 쓴다.
    assert done3["paid_until"] == done4["paid_until"]
    # Failed turns are free: only q3 and q4 used the budget.
    # 실패한 턴은 세지 않는다: q3·q4만 한도를 썼다.
    assert done4["remaining"] == settings.daily_chat_limit - 2
    answers = await _answers(factory)
    assert [a.meta["backend"] for a in answers] == ["local", "local", "anthropic", "anthropic"]
    assert answers[2].meta["paid_until"] == done3["paid_until"]


async def test_a_failed_paid_turn_keeps_the_window(
    api_harness: ApiHarness, local_with_key: None
) -> None:
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    app.dependency_overrides[chat_mod.get_graph] = lambda: FailingLocalGraph()

    first = await _ask(client, headers, "q1", None)
    session_id = first[0][1]["session_id"]
    await _ask(client, headers, "q2", session_id)
    third = await _ask(client, headers, "q3", session_id)
    assert third[-1][1]["error"]["message"] == PAID_FAILURE

    states = _capture_graph_states(app, *_HAPPY)
    await _ask(client, headers, "q4", session_id)
    assert states[0]["answer_backend"] == "anthropic"
    answers = await _answers(factory)
    assert answers[2].meta["paid_until"] == answers[3].meta["paid_until"]


async def test_without_a_key_failures_stay_local(
    api_harness: ApiHarness, local_with_key: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    client, factory, app = api_harness
    _, headers = await _seed_user(factory)
    app.dependency_overrides[chat_mod.get_graph] = lambda: FailingLocalGraph()

    first = await _ask(client, headers, "q1", None)
    session_id = first[0][1]["session_id"]
    await _ask(client, headers, "q2", session_id)
    states = _capture_graph_states(app, *_HAPPY)
    third = await _ask(client, headers, "q3", session_id)

    assert first[-1][1]["error"]["message"] == failure_message(
        Decision(backend="local", failures=0)
    )
    assert states[0]["answer_backend"] == "local"
    assert "paid_until" not in next(d for e, d in third if e == "done")


async def test_member_questions_pass_the_router_whatever_route_was_sent(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A member's RAG turn goes to the router with no route picked (운하 2027-01-01), even
    # when the request names one: members have no route to choose. What a member may
    # read is still the curated notes, by the permission filter (ADR-034).
    # 부원의 RAG 턴은 고른 라우트 없이 라우터로 간다 (운하 2027-01-01). 요청에 라우트가
    # 적혀 있어도 같다. 부원은 라우트를 고를 수 없다. 부원이 읽을 수 있는 것은 여전히
    # 권한 필터가 정한 정리 노트다 (ADR-034).
    client, factory, app = api_harness
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: True)
    _, headers = await _seed_user(factory, role="member")
    states = _capture_graph_states(app, *_HAPPY)

    response = await client.post(
        "/chat/stream",
        json={"query": "녹차 온도", "mode": "rag", "route": "handover"},
        headers=headers,
    )

    assert response.status_code == 200
    assert states[0]["forced_route"] is None
    assert states[0]["user"]["role"] == "member"
    answers = await _answers(factory)
    assert answers[0].meta["route"] == "knowledge_query"


async def test_member_web_requests_become_plain_answers(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    # A plain answer never searches, so a dead Qdrant must not matter.
    # 일반 답은 검색하지 않으니 Qdrant가 죽어도 상관없어야 한다.
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: False)
    _, headers = await _seed_user(factory, role="member")
    states = _capture_graph_states(
        app,
        {
            "plain_generate": {
                "answer": "(동아리 자료·웹 근거 없음 — 일반 지식 답변)\n일반 답변",
                "model_used": "qwen3.5:9b",
                "citations": [],
            }
        },
    )

    response = await client.post(
        "/chat/stream", json={"query": "녹차 온도", "mode": "web"}, headers=headers
    )

    assert response.status_code == 200
    assert states[0]["forced_route"] == Route.CHAT
    answers = await _answers(factory)
    assert answers[0].meta["route"] == "chat"


async def test_a_greeting_goes_to_the_router_like_any_message(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 2026-12-09: "안녕" went to the knowledge search and listed a member roster. Since
    # 운하 2027-01-02 no phrase list catches it: the router places it as chat.
    # 2026-12-09: "안녕"이 지식 검색으로 가서 부원 명단을 나열했다. 운하 2027-01-02부터
    # 문구 목록으로 잡지 않는다: 라우터가 대화로 분류한다.
    client, factory, app = api_harness
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: True)
    _, headers = await _seed_user(factory, role="staff")
    states = _capture_graph_states(
        app,
        {"router": {"route": "chat", "retries": 0}},
        {"plain_generate": {"answer": "안녕하세요!", "model_used": "qwen3.5:9b", "citations": []}},
    )

    response = await client.post(
        "/chat/stream", json={"query": "안녕", "mode": "rag", "route": "auto"}, headers=headers
    )

    assert response.status_code == 200
    assert states[0]["forced_route"] is None
    events = _events(response.text)
    assert ("route", {"route": "chat"}) in events
    stages = [data["stage"] for event, data in events if event == "status"]
    assert stages[0] == "routing" and "retrieving" not in stages
    answers = await _answers(factory)
    assert answers[0].content == "안녕하세요!"
    assert answers[0].meta["route"] == "chat"
    async with factory() as session:
        retrievals = (await session.execute(select(RetrievalEvent))).scalars().all()
    assert retrievals == []


async def test_every_turn_starts_with_the_routing_stage_on_its_answer_row(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The buttons' turns pass the router too, so their rows carry a stage while written.
    # 버튼으로 시작한 턴도 라우터를 지나므로, 쓰이는 동안 행에 단계가 있다.
    client, factory, app = api_harness
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: False)
    _, headers = await _seed_user(factory, role="staff")
    seen: list[dict[str, Any]] = []

    class ProbingGraph:
        async def astream(
            self, state: Any, config: Any, stream_mode: str
        ) -> AsyncIterator[dict[str, Any]]:
            seen.extend(dict(row.meta) for row in await _answers(factory))
            yield {"plain_generate": {"answer": "일반 답변", "model_used": "none", "citations": []}}

    app.dependency_overrides[chat_mod.get_graph] = lambda: ProbingGraph()
    response = await client.post(
        "/chat/stream", json={"query": "녹차 온도", "mode": "plain"}, headers=headers
    )

    assert response.status_code == 200
    assert seen[0]["route"] == "chat"
    assert seen[0]["stage"] == "routing"


async def test_member_limit_message_names_the_member_cap(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, factory, app = api_harness
    monkeypatch.setattr(settings, "member_daily_chat_limit", 1)
    _, headers = await _seed_user(factory, role="member")
    _override_graph(app, *_HAPPY)

    first = await client.post("/chat/stream", json={"query": "q1"}, headers=headers)
    second = await client.post("/chat/stream", json={"query": "q2"}, headers=headers)

    assert first.status_code == 200
    assert second.status_code == 429
    assert "1회" in second.json()["error"]["message"]


async def test_a_member_web_request_stays_web_where_our_own_search_is_set_up(
    api_harness: ApiHarness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 운하 2027-01-02: members search the web too, once our own search has its keys.
    # 운하 2027-01-02: 자체 검색의 키가 있으면 부원도 웹 검색을 쓴다.
    client, factory, app = api_harness
    monkeypatch.setattr(chat_mod, "_qdrant_ready", lambda: False)
    monkeypatch.setattr(settings, "naver_client_id", "id-test")
    monkeypatch.setattr(settings, "naver_client_secret", "secret-test")
    _, headers = await _seed_user(factory, role="member")
    citations = [{"kind": "web", "title": "공식", "url": "https://example.test"}]
    states = _capture_graph_states(
        app,
        {
            "web_generate": {
                "answer": "(웹 검색 결과 — 동아리 내부 자료 아님)\n공개 답변",
                "model_used": "none",
                "citations": citations,
            }
        },
    )

    response = await client.post(
        "/chat/stream",
        json={"query": "서울 카페쇼 일정", "mode": "web", "route": "handover"},
        headers=headers,
    )

    assert response.status_code == 200
    # Web stays web; the route a member sends is still not taken as a choice.
    # 웹은 웹으로 간다. 부원이 보낸 라우트는 여전히 선택으로 치지 않는다.
    assert states[0]["forced_route"] == Route.WEB_QUERY
    answers = await _answers(factory)
    assert answers[0].meta["route"] == "web_query"
    assert answers[0].meta["citations"] == citations
