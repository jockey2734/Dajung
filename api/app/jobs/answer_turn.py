"""Answer turns that run apart from the connection that asked for them.

질문한 연결과 따로 도는 답변 턴.
Before 2026-12-05 the graph ran inside the SSE response: a refresh or a closed tab
cancelled it and the answer was never saved (2 of 17 questions had none). Now the
route saves an empty answer row ("streaming") and starts a turn here; the turn writes
its events to a feed the SSE response relays, keeps the row's stage current, and
saves the answer as completed or failed whether or not anyone is still reading.
2026-12-05 전에는 그래프가 SSE 응답 안에서 돌아, 새로고침하거나 탭을 닫으면 취소되고
답이 저장되지 않았다(질문 17개 중 2개가 답 없음). 이제 라우트가 빈 답변 행("streaming")을
저장하고 여기서 턴을 시작한다. 턴은 SSE 응답이 전달할 피드에 이벤트를 쓰고, 행의 단계를
갱신하고, 읽는 쪽이 남아 있든 없든 답을 completed 또는 failed로 저장한다.
"""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from api.app import created_files
from api.app.answer_files import named_shared_files
from api.app.core.clock import now_kst
from api.app.core.config import settings
from api.app.core.logging import get_logger
from api.app.core.paid_fallback import (
    GENERIC_FAILURE,
    LLM_DOWN,
    Decision,
    failure_message,
    global_decision,
)
from api.app.core.pii import mask_pii
from api.app.core.quota import remaining_today
from api.app.core.roles import is_executive
from api.app.db.models import (
    ChatSession,
    Message,
    ModelRun,
    RetrievalEvent,
    SharedFile,
    User,
)
from api.app.graph.state import Route, State
from api.app.llm import usage
from api.app.llm.chat_backend import provider_of
from api.app.rag.file_request import without_file_phrase

log = get_logger(__name__)

# One SSE event as sse-starlette takes it; None closes the feed.
# sse-starlette가 받는 SSE 이벤트 하나. None은 피드를 닫는다.
Feed = asyncio.Queue[dict[str, str] | None]

# Initial title = first 30 chars of the first question; replaced after the first
# answer by a short model-made title of the question (webapp-plan §4.2, session_title).
# 초기 제목 = 첫 질문 앞 30자. 첫 응답 후 질문으로 모델이 만든 짧은 제목으로 교체
# (webapp-plan §4.2, session_title).
TITLE_CHARS = 30

_STATUS_LABELS = {
    "routing": "질문을 분류하고 있어요",
    "retrieving": "자료를 검색하고 있어요",
    "generating": "답변을 정리하고 있어요",
}
# A create request shows its own line while the document is written
# (운하 2027-01-01).
# 제작 요청은 문서를 쓰는 동안 자기 문구를 보인다 (운하 2027-01-01).
CREATING_LABEL = "문서를 만들고 있어요"
# A web question shows this while the web is searched (운하 2027-01-02).
# 웹 질문은 웹을 검색하는 동안 이 문구를 보인다 (운하 2027-01-02).
WEB_SEARCHING_LABEL = "웹 검색 중..."
# The archive refused the file: the document still reaches the person, as text.
# 아카이브가 파일을 받지 못했다: 문서는 글로라도 전한다.
SAVE_FAILED = "파일로 저장하지 못해 글로 보여 드려요."

# Routes that answer without searching the club material (운하 2027-01-02).
# 동아리 자료를 검색하지 않고 답하는 라우트 (운하 2027-01-02).
_NO_SEARCH_ROUTES = (Route.WEB_QUERY.value, Route.CHAT.value)
_ANSWER_NODES = (
    "generate",
    "generate_handover",
    "clarify",
    "offer_web",
    "web_generate",
    "plain_generate",
)

# Strong references: the event loop keeps only weak ones to running tasks.
# 강한 참조: 이벤트 루프는 실행 중인 태스크를 약하게만 참조한다.
_RUNNING: set[asyncio.Task[None]] = set()


@dataclass(frozen=True)
class Turn:
    """One question whose answer row is already saved as "streaming".

    답변 행이 이미 "streaming"으로 저장된 질문 하나.
    """

    session_id: uuid.UUID
    message_id: uuid.UUID
    user_id: uuid.UUID
    question: str
    route: str
    is_new: bool
    state: State
    # Local or paid for this turn (ADR-033); None = the configured backend.
    # 이번 턴이 로컬인지 유료인지 (ADR-033). None이면 설정된 백엔드.
    decision: Decision | None = None


def stale_before() -> datetime:
    """Answer rows still streaming from before this time will never finish.

    이 시각 전부터 streaming인 답변 행은 끝나지 않는다.
    """
    return datetime.now(UTC) - timedelta(seconds=settings.chat_turn_stale_s)


def start_turn(turn: Turn, graph: Any, factory: async_sessionmaker[AsyncSession]) -> Feed:
    """Run the turn in the background and return the feed of its SSE events.

    턴을 백그라운드에서 돌리고 그 SSE 이벤트 피드를 돌려준다.
    """
    feed: Feed = asyncio.Queue()
    task = asyncio.create_task(run_turn(turn, graph, factory, feed))
    _RUNNING.add(task)
    task.add_done_callback(_RUNNING.discard)
    return feed


async def wait_for_turns() -> None:
    """Wait until every running turn has finished.

    실행 중인 턴이 모두 끝날 때까지 기다린다.
    """
    await asyncio.gather(*_RUNNING, return_exceptions=True)


async def cancel_turns() -> None:
    """Cancel every running turn (shutdown); startup cleanup marks their rows failed.

    실행 중인 턴을 모두 취소한다(종료 시). 그 행은 시작 정리가 실패로 표시한다.
    """
    for task in list(_RUNNING):
        task.cancel()
    await wait_for_turns()


async def fail_unfinished_answers(factory: async_sessionmaker[AsyncSession]) -> int:
    """Mark answer rows left "streaming" by a stopped server as failed; return the count.

    멈춘 서버가 "streaming"으로 남긴 답변 행을 실패로 표시하고 개수를 돌려준다.
    Runs at startup, before any turn exists — the api runs one process.
    시작할 때, 턴이 생기기 전에 돈다 — api는 프로세스 하나로 돈다.
    """
    async with factory() as session:
        result = await session.execute(
            update(Message)
            .where(Message.role == "assistant", Message.status == "streaming")
            .values(status="failed", error_code="interrupted")
        )
        await session.commit()
    return int(getattr(result, "rowcount", 0) or 0)


def _sse(event: str, payload: dict[str, Any]) -> dict[str, str]:
    return {"event": event, "data": json.dumps(payload, ensure_ascii=False)}


def _status(stage: str, label: str | None = None) -> dict[str, str]:
    return _sse("status", {"stage": stage, "label": label or _STATUS_LABELS[stage]})


def _chunk_text(text: str, size: int) -> list[str]:
    return [text[i : i + size] for i in range(0, len(text), size)] or [""]


async def _auto_title(question: str) -> str:
    """Short session title from the question; empty string when none fits.

    질문으로 만든 짧은 세션 제목. 알맞은 제목이 없으면 빈 문자열.
    """
    from starlette.concurrency import run_in_threadpool

    from api.app.llm.session_title import make_title

    return await run_in_threadpool(make_title, question, TITLE_CHARS)


async def _set_stage(
    factory: async_sessionmaker[AsyncSession],
    message_id: uuid.UUID,
    stage: str,
    label: str | None = None,
) -> None:
    """Keep the row's stage current, with the line shown for it when it has its own.

    행의 단계를 최신으로 둔다. 그 단계에 자기 문구가 있으면 함께 남긴다.
    A page opened mid-answer reads both, so it shows the same line the stream sent.
    답하는 도중에 연 화면은 둘 다 읽어서, 스트림이 보낸 것과 같은 문구를 보인다.
    """
    async with factory() as session:
        row = await session.get(Message, message_id)
        if row is not None:
            meta = {k: v for k, v in row.meta.items() if k != "stage_label"}
            meta["stage"] = stage
            if label is not None:
                meta["stage_label"] = label
            row.meta = meta
            await session.commit()


def _decision(turn: Turn) -> Decision:
    return turn.decision or global_decision()


@dataclass
class _Outcome:
    """What the graph produced, gathered while relaying its updates.

    그래프 결과 — 업데이트를 전달하면서 모은다.
    """

    route: str
    answer: str = ""
    model_used: str = ""
    offer: str = ""
    citations: list[dict[str, Any]] | None = None
    reranked: list[dict[str, Any]] | None = None
    # A create request (운하 2027-01-01): the format asked for, whether it changes
    # an earlier file, whether a document body came out and had material, and the
    # record of the saved file.
    # 제작 요청 (운하 2027-01-01): 요청한 형식, 앞 파일을 고치는지, 문서 본문이
    # 나왔는지와 자료가 있었는지, 저장한 파일의 기록.
    file_format: str | None = None
    revise: bool = False
    document: bool = False
    document_grounded: bool = True
    created_file: dict[str, Any] | None = None
    # Search time = router done → last rerank done (retries included); None if no rerank.
    # 검색 시간 = 라우터 끝 → 마지막 리랭크 끝 (재시도 포함). 리랭크가 없으면 None.
    search_started: float | None = None
    search_ms: int | None = None
    # Token counts of every model call in this turn (llm/usage).
    # 이 턴의 모든 모델 호출 토큰 수 (llm/usage).
    tokens: usage.TokenTally = field(default_factory=usage.TokenTally)


async def run_turn(
    turn: Turn, graph: Any, factory: async_sessionmaker[AsyncSession], feed: Feed
) -> None:
    """Run the graph, relay its events to `feed`, and save the answer row.

    그래프를 돌리고 이벤트를 `feed`에 전달하고 답변 행을 저장한다.
    Event order (webapp-plan §7): status* → route → token* → citations → done, or
    error. The route sends `session` itself before relaying.
    이벤트 순서 (webapp-plan §7): status* → route → token* → citations → done, 오류 시
    error. `session`은 라우트가 전달 전에 직접 보낸다.
    """
    started = time.monotonic()
    outcome = _Outcome(route=turn.route, tokens=usage.start_tally())
    try:
        await feed.put(_status("routing"))
        config = {"configurable": {"thread_id": str(turn.session_id)}}
        async for step in graph.astream(turn.state, config, stream_mode="updates"):
            for node, out in step.items():
                await _relay(node, out, outcome, turn, factory, feed)
        if outcome.document:
            await _file_answer(turn, outcome, feed)
        latency_ms = int((time.monotonic() - started) * 1000)
        remaining = await _save_answer(turn, outcome, latency_ms, factory)
        done: dict[str, Any] = {
            "latency_ms": latency_ms,
            "model_used": outcome.model_used,
            "session_id": str(turn.session_id),
            "remaining": remaining,
        }
        paid_until = _decision(turn).paid_until
        if paid_until is not None:
            done["paid_until"] = paid_until.isoformat()
        if outcome.offer:
            done["offer"] = outcome.offer
        await feed.put(_sse("done", done))
    except Exception as exc:
        # Never leak a traceback into the stream — map to §3 codes.
        # 스트림에 트레이스백을 흘리지 않는다 — §3 코드로 매핑.
        code = "qdrant_down" if "qdrant" in type(exc).__module__.lower() else LLM_DOWN
        decision = _decision(turn)
        log.error("chat turn failed", error=str(exc), code=code, backend=decision.backend)
        await _save_failure(turn, outcome.route, code, factory)
        message = failure_message(decision) if code == LLM_DOWN else GENERIC_FAILURE
        await feed.put(_sse("error", {"error": {"code": code, "message": message}}))
    finally:
        feed.put_nowait(None)


async def _relay(
    node: str,
    out: dict[str, Any],
    outcome: _Outcome,
    turn: Turn,
    factory: async_sessionmaker[AsyncSession],
    feed: Feed,
) -> None:
    if node == "router":
        outcome.route = str(out.get("route", ""))
        file_format = out.get("file_format")
        outcome.file_format = str(file_format) if file_format else None
        outcome.revise = bool(out.get("revise"))
        await feed.put(_sse("route", {"route": outcome.route}))
        # A turn that does not search the club material is not told "자료를 검색하고
        # 있어요" (운하 2027-01-02).
        # 동아리 자료를 검색하지 않는 턴에는 "자료를 검색하고 있어요"를 보내지 않는다
        # (운하 2027-01-02).
        if outcome.route not in _NO_SEARCH_ROUTES:
            outcome.search_started = time.monotonic()
            await _set_stage(factory, turn.message_id, "retrieving")
            await feed.put(_status("retrieving"))
        elif outcome.route == Route.WEB_QUERY.value:
            # A web question says what it is doing instead (운하 2027-01-02).
            # 웹 질문은 대신 지금 하는 일을 말한다 (운하 2027-01-02).
            await _set_stage(factory, turn.message_id, "retrieving", WEB_SEARCHING_LABEL)
            await feed.put(_status("retrieving", WEB_SEARCHING_LABEL))
    elif node == "web_search":
        # Found material is now written into an answer. "none" and "failed" are said
        # at once, and without our own search the web is still being searched.
        # 찾은 자료로 이제 답을 쓴다. "없음"과 "실패"는 바로 말하고, 자체 검색이 없으면
        # 아직 웹을 검색하는 중이다.
        if out.get("web_outcome") == "found":
            await _set_stage(factory, turn.message_id, "generating")
            await feed.put(_status("generating"))
    elif node == "rerank":
        outcome.reranked = list(out.get("reranked", []))
        if outcome.search_started is not None:
            outcome.search_ms = int((time.monotonic() - outcome.search_started) * 1000)
        creating = outcome.route == Route.CREATE_REQUEST.value
        label = CREATING_LABEL if creating else None
        await _set_stage(factory, turn.message_id, "generating", label)
        await feed.put(_status("generating", label))
    elif node == "generate_document":
        # A document body is not streamed as the answer: it becomes a file after
        # cite (run_turn). What came out instead of one (a refusal) is the answer.
        # 문서 본문은 답으로 흘려 보내지 않는다: cite 뒤에 파일이 된다 (run_turn).
        # 문서 대신 나온 글(거절)은 그대로 답이다.
        outcome.answer = mask_pii(str(out.get("answer", "")))
        outcome.model_used = str(out.get("model_used", ""))
        outcome.document = bool(out.get("document"))
        outcome.document_grounded = bool(out.get("document_grounded"))
        if not outcome.document:
            for piece in _chunk_text(outcome.answer, settings.sse_chunk_chars):
                await feed.put(_sse("token", {"text": piece}))
    elif node in _ANSWER_NODES or (node == "file_list" and out.get("file_list_hit")):
        if node == "file_list":
            # The listed files are this turn's sources (plan J); rerank did not run.
            # 나열한 파일이 이번 턴의 출처다 (계획 J). 리랭크는 돌지 않았다.
            outcome.reranked = list(out.get("reranked", []))
        outcome.answer = mask_pii(str(out.get("answer", "")))
        outcome.model_used = str(out.get("model_used", ""))
        outcome.offer = str(out.get("offer", outcome.offer))
        # Pseudo token stream — whole answers re-chunked; true token streaming
        # lands with a streaming generate node.
        # 유사 토큰 스트림 — 통째 답변 재분할. 진짜 스트리밍은 generate 노드
        # 스트리밍 전환 때.
        for piece in _chunk_text(outcome.answer, settings.sse_chunk_chars):
            await feed.put(_sse("token", {"text": piece}))
        if node == "web_generate":
            outcome.citations = list(out.get("citations", []))
            await feed.put(_sse("citations", {"citations": outcome.citations}))
    elif node == "cite":
        outcome.answer = mask_pii(str(out.get("answer", outcome.answer)))
        outcome.citations = list(out.get("citations", []))
        await feed.put(_sse("citations", {"citations": outcome.citations}))


async def _file_answer(turn: Turn, outcome: _Outcome, feed: Feed) -> None:
    """Make the files from the document body and write the chat reply for them.

    문서 본문으로 파일을 만들고, 그에 대한 채팅 답 글을 쓴다.
    The reply is written here, not by the model (운하 2027-01-01). If the archive
    cannot take the file, the document is shown as the answer instead.
    답 글은 모델이 아니라 여기서 쓴다 (운하 2027-01-01). 아카이브가 파일을 받지 못하면
    문서를 답으로 보여 준다.
    """
    fallback = without_file_phrase(turn.question)[:TITLE_CHARS]
    title, body = created_files.split_title(outcome.answer, fallback)
    previous = turn.state.get("previous_document") if outcome.revise else None
    references = created_files.references_for(outcome.citations or [])
    if previous:
        references = created_files.merge_references(previous.get("references", []), references)
    try:
        record = await run_in_threadpool(
            created_files.save,
            title=title,
            body=body,
            references=references,
            created_on=now_kst().date().isoformat(),
            asked_format=outcome.file_format,
            previous=previous,
            session_id=str(turn.session_id),
            message_id=str(turn.message_id),
        )
    except Exception as exc:
        log.error("created file not saved", error=str(exc), session_id=str(turn.session_id))
        outcome.answer = f"{SAVE_FAILED}\n\n{outcome.answer}"
    else:
        outcome.created_file = record
        outcome.answer = created_files.reply_text(
            title, grounded=outcome.document_grounded or bool(references)
        )
        await feed.put(
            _sse(
                "file",
                {
                    "file": record,
                    "session_id": str(turn.session_id),
                    "message_id": str(turn.message_id),
                },
            )
        )
    for piece in _chunk_text(outcome.answer, settings.sse_chunk_chars):
        await feed.put(_sse("token", {"text": piece}))


async def _shared_files(
    turn: Turn, outcome: _Outcome, factory: async_sessionmaker[AsyncSession]
) -> list[str]:
    """Ids of the shared files this answer's cited notes name; 집행부 and up only.

    이 답이 인용한 노트에 이름이 적힌 공유 파일의 id. 집행부 이상만.
    An extra, so a failure leaves the cards out and never the answer.
    덤이므로 실패하면 카드만 빠지고 답은 남는다.
    """
    if not outcome.citations or not outcome.reranked:
        return []
    try:
        async with factory() as session:
            user = await session.get(User, turn.user_id)
            if user is None or not is_executive(user.role):
                return []
            rows = (await session.execute(select(SharedFile.id, SharedFile.path))).all()
        shared = {row.id: row.path for row in rows}
        return [str(i) for i in named_shared_files(outcome.citations, outcome.reranked, shared)]
    except Exception as exc:
        log.warning("shared_file_cards_failed", error=str(exc))
        return []


async def _save_answer(
    turn: Turn,
    outcome: _Outcome,
    latency_ms: int,
    factory: async_sessionmaker[AsyncSession],
) -> int | None:
    """Complete the answer row with its run records; return today's remaining questions.

    답변 행을 실행 기록과 함께 완료하고, 오늘 남은 질문 수를 돌려준다.
    """
    shared_files = await _shared_files(turn, outcome, factory)
    async with factory() as session:
        row = await session.get(Message, turn.message_id)
        chat = await session.get(ChatSession, turn.session_id)
        user = await session.get(User, turn.user_id)
        assert row is not None and chat is not None and user is not None
        meta: dict[str, Any] = {
            "route": outcome.route,
            "model_used": outcome.model_used,
            "citations": outcome.citations or [],
            "latency_ms": latency_ms,
            **_decision(turn).meta(),
        }
        if outcome.offer:
            meta["offer"] = outcome.offer
        if outcome.created_file:
            meta["created_file"] = outcome.created_file
        if shared_files:
            # Ids only: the chat reads names from GET /shared-files, so a file no longer
            # shared loses its card in old answers too.
            # id만 남긴다: 채팅은 이름을 GET /shared-files에서 읽으므로, 공유를 멈춘 파일은
            # 지난 답에서도 카드가 사라진다.
            meta["shared_files"] = shared_files
        row.content = outcome.answer
        row.status = "completed"
        row.meta = meta
        model_run = ModelRun(
            message_id=row.id,
            session_id=turn.session_id,
            model_provider=provider_of(outcome.model_used),
            model_name=outcome.model_used or "none",
            prompt_version="answer_rules_v1",
            input_tokens=outcome.tokens.input_tokens,
            output_tokens=outcome.tokens.output_tokens,
            total_tokens=outcome.tokens.total_tokens,
            latency_ms=latency_ms,
            cost_usd=None,
            finish_reason=None,
            params={},
            error_message=None,
        )
        session.add(model_run)
        await session.flush()
        # Only a turn that searched the club material leaves a retrieval record.
        # 동아리 자료를 검색한 턴만 검색 기록을 남긴다.
        if outcome.route not in _NO_SEARCH_ROUTES:
            session.add(_retrieval_event(turn, outcome, row.id, model_run.id))
        chat.last_message_at = datetime.now(UTC)
        if turn.is_new and outcome.answer:
            # Model-made short title after the first answer (webapp-plan §4.2); keep the
            # truncated question on any failure or a title that looks wrong.
            # 첫 응답 후 모델이 만든 짧은 제목 (webapp-plan §4.2). 실패하거나 이상한
            # 제목이면 잘라낸 질문을 유지한다.
            new_title = await _auto_title(turn.question)
            # The user may have renamed the chat while the answer or title was being made;
            # read the flag again right before writing.
            # 답이나 제목을 만드는 동안 사용자가 이름을 바꿨을 수 있어, 쓰기 직전에 다시 읽는다.
            await session.refresh(chat, ["meta"])
            if new_title and chat.meta.get("title_by") != "user":
                chat.title = new_title
        await session.commit()
        return await remaining_today(session, user)


def _retrieval_event(
    turn: Turn, outcome: _Outcome, message_id: uuid.UUID, model_run_id: uuid.UUID
) -> RetrievalEvent:
    # A doc citation's marker [n] is the n-th reranked source (rag/answer.citations_for).
    # 문서 인용 마커 [n]은 리랭크 n번째 자료다 (rag/answer.citations_for).
    cited = {
        citation.get("marker")
        for citation in outcome.citations or []
        if citation.get("kind") == "doc"
    }
    return RetrievalEvent(
        message_id=message_id,
        model_run_id=model_run_id,
        query_text=turn.question,
        filters={"route": outcome.route},
        top_k=len(outcome.reranked or []),
        chunks=[
            {
                "doc_id": item.get("payload", {}).get("doc_id"),
                "chunk_id": item.get("payload", {}).get("chunk_index"),
                "score": item.get("rerank_score"),
                "rank": index + 1,
                "cited": index + 1 in cited,
            }
            for index, item in enumerate(outcome.reranked or [])
        ],
        latency_ms=outcome.search_ms,
    )


async def _save_failure(
    turn: Turn, route: str, code: str, factory: async_sessionmaker[AsyncSession]
) -> None:
    try:
        async with factory() as session:
            row = await session.get(Message, turn.message_id)
            if row is not None:
                row.content = ""
                row.status = "failed"
                row.error_code = code
                row.meta = {"route": route, **_decision(turn).meta()}
                await session.commit()
    except Exception:
        log.error("failed-turn logging also failed", session_id=str(turn.session_id))
