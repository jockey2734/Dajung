"""Chat SSE endpoint — graph-backed answers with citations.

채팅 SSE 엔드포인트 — 그래프 기반 인용 답변.
Event order (webapp-plan §7): session? → status* → route → token* →
citations → done, or error then close.
이벤트 순서 (webapp-plan §7): session? → status* → route → token* →
citations → done, 오류 시 error 후 종단.
The answer runs in jobs/answer_turn apart from this response, so a dropped
connection still gets its answer saved (2026-12-05).
답변은 이 응답과 따로 jobs/answer_turn에서 돌아, 연결이 끊겨도 답이 저장된다
(2026-12-05).
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from html import escape
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sse_starlette.sse import EventSourceResponse

from api.app import created_files
from api.app.core.config import settings
from api.app.core.deps import CurrentUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.core.paid_fallback import decide, load_recent
from api.app.core.pii import mask_pii
from api.app.core.quota import quota_status
from api.app.core.roles import MEMBER
from api.app.db.base import get_session_factory
from api.app.db.models import Attachment, ChatSession, Message, User, UserMemory
from api.app.graph.history import truncate_history
from api.app.graph.state import Route, State
from api.app.jobs.answer_turn import TITLE_CHARS, Turn, stale_before, start_turn
from api.app.llm.chat_backend import web_open_to
from api.app.llm.follow_ups import cancel_follow_ups
from api.app.schemas.chat import ChatStreamRequest

log = get_logger(__name__)

router = APIRouter(tags=["chat"])


def get_graph() -> Any:
    """Return the compiled graph; dependency-overridden in tests.

    컴파일된 그래프를 돌려준다. 테스트에서는 의존성 오버라이드한다.
    """
    from api.app.graph.graph import get_app

    return get_app()


GraphDep = Annotated[Any, Depends(get_graph)]
SessionFactoryDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)]


def _qdrant_ready() -> bool:
    """Cheap reachability check before touching heavy models.

    무거운 모델을 건드리기 전의 값싼 연결 확인.
    """
    from api.app.rag.qdrant_store import get_client

    try:
        return bool(get_client().collection_exists(settings.collection))
    except Exception:
        return False


def _unique_attachment_ids(ids: list[uuid.UUID]) -> list[uuid.UUID]:
    seen: set[uuid.UUID] = set()
    out: list[uuid.UUID] = []
    for attachment_id in ids:
        if attachment_id not in seen:
            seen.add(attachment_id)
            out.append(attachment_id)
    return out


async def _load_attachments(
    session: Any, user_id: uuid.UUID, attachment_ids: list[uuid.UUID]
) -> list[Attachment]:
    unique_ids = _unique_attachment_ids(attachment_ids)
    if not unique_ids:
        return []
    result = await session.execute(
        select(Attachment).where(
            Attachment.id.in_(unique_ids),
            Attachment.deleted_at.is_(None),
        )
    )
    by_id = {attachment.id: attachment for attachment in result.scalars().all()}
    if len(by_id) != len(unique_ids) or any(item.user_id != user_id for item in by_id.values()):
        raise ApiError(403, "forbidden", "첨부 파일을 사용할 권한이 없습니다.")
    attachments = [by_id[attachment_id] for attachment_id in unique_ids]
    if any(item.parse_status != "parsed" for item in attachments):
        raise ApiError(400, "validation", "파싱이 완료된 첨부만 사용할 수 있습니다.")
    if any(item.message_id is not None for item in attachments):
        raise ApiError(400, "validation", "이미 전송된 첨부는 다시 사용할 수 없습니다.")
    return attachments


async def _load_user_memory(session: Any, user: User) -> str | None:
    # Switched off on the personal page: answers skip it (owner, 2026-12-06).
    # 개인 페이지에서 끄면 답변에 쓰지 않는다 (운하, 2026-12-06).
    if not user.memory_enabled:
        return None
    memory = await session.get(UserMemory, user.id)
    if memory is None or not memory.content.strip():
        return None
    return str(memory.content)


async def _load_history(
    session: Any, session_id: uuid.UUID, before_sequence_no: int
) -> list[dict[str, str]]:
    result = await session.execute(
        select(Message.role, Message.content)
        .where(
            Message.session_id == session_id,
            Message.sequence_no < before_sequence_no,
            Message.role.in_(("user", "assistant")),
            Message.deleted_at.is_(None),
            or_(Message.role == "user", Message.status == "completed"),
        )
        .order_by(Message.sequence_no.desc())
        .limit(settings.history_max_messages)
    )
    rows = result.all()
    return truncate_history(
        [{"role": str(row.role), "content": str(row.content)} for row in reversed(rows)]
    )


async def _load_previous_document(
    session: Any, session_id: uuid.UUID, before_sequence_no: int
) -> dict[str, Any] | None:
    """The file made most recently in this chat, as a change request needs it.

    이 대화에서 가장 최근에 만든 파일을, 고쳐 달라는 요청에 필요한 만큼.
    `fresh` is True when it was the last answer: only then may a message that names
    no file ("표 하나 추가해서 다시") be a create request (운하 2027-01-01).
    `fresh`는 그 파일이 바로 앞 답이었을 때 True다. 그때만 파일을 가리키지 않는 말("표 하나
    추가해서 다시")이 제작 요청이 될 수 있다 (운하 2027-01-01).
    """
    result = await session.execute(
        select(Message.meta)
        .where(
            Message.session_id == session_id,
            Message.sequence_no < before_sequence_no,
            Message.role == "assistant",
            Message.status == "completed",
            Message.deleted_at.is_(None),
        )
        .order_by(Message.sequence_no.desc())
        .limit(settings.history_max_messages)
    )
    for index, meta in enumerate(result.scalars()):
        record = meta.get("created_file") if isinstance(meta, dict) else None
        if isinstance(record, dict):
            previous = await run_in_threadpool(created_files.load_previous, record)
            return {**previous, "fresh": index == 0} if previous is not None else None
    return None


async def _ensure_not_answering(session: Any, session_id: uuid.UUID) -> None:
    """Refuse a question while this session's last one is still being answered.

    이 세션의 앞 질문에 아직 답하는 중이면 새 질문을 거절한다.
    Two turns at once would share one graph thread. A row streaming for longer than
    settings.chat_turn_stale_s will never finish: mark it failed and go on.
    동시에 두 턴이 돌면 그래프 스레드 하나를 같이 쓴다. settings.chat_turn_stale_s보다
    오래 streaming인 행은 끝나지 않으므로 실패로 표시하고 진행한다.
    """
    answering = (
        select(Message.id)
        .where(
            Message.session_id == session_id,
            Message.role == "assistant",
            Message.status == "streaming",
        )
        .limit(1)
    )
    if (await session.execute(answering.where(Message.created_at >= stale_before()))).first():
        raise ApiError(
            409,
            "answer_in_progress",
            "앞 질문에 아직 답하고 있어요. 답이 끝난 뒤 보내 주세요.",
        )
    await session.execute(
        update(Message)
        .where(
            Message.session_id == session_id,
            Message.role == "assistant",
            Message.status == "streaming",
        )
        .values(status="failed", error_code="interrupted")
    )


def _forced_route(body: ChatStreamRequest) -> Route | None:
    """The route this turn picked, or None to let the router decide.

    이번 턴이 고른 라우트. 없으면 None이고 라우터가 정한다.
    The offer buttons under a "no material" answer send a mode: web search or a plain
    answer. Each is a picked route, so every turn starts at the router
    (운하 2027-01-02).
    "자료 없음" 답 아래의 제안 버튼은 mode를 보낸다: 웹 검색이나 일반 답. 둘 다 고른
    라우트라서 모든 턴이 라우터에서 시작한다 (운하 2027-01-02).
    """
    if body.mode == "web":
        return Route.WEB_QUERY
    if body.mode == "plain":
        return Route.CHAT
    return Route(f"{body.route}_query") if body.route != "auto" else None


def _attachment_context(attachments: list[Attachment]) -> str:
    if not attachments:
        return ""
    blocks = []
    for item in attachments:
        name = escape(item.original_filename, quote=True)
        text = escape(item.parsed_text[: settings.attachment_max_chars], quote=False)
        blocks.append(f'<attachment name="{name}">\n{text}\n</attachment>')
    return "\n\n".join(blocks)


@router.post("/chat/stream")
async def chat_stream(
    body: ChatStreamRequest,
    current: CurrentUser,
    session: SessionDep,
    graph: GraphDep,
    factory: SessionFactoryDep,
) -> EventSourceResponse:
    # Normal members search the curated tea/coffee/equipment/club-basics notes only
    # (ADR-034). They use web search where our own search is set up (운하 2027-01-02);
    # elsewhere web becomes a plain answer. Their questions pass the router like
    # everyone's (운하 2027-01-01): a route a member sends is never taken as a choice,
    # and the router turns a handover result into a knowledge search.
    # 일반 부원은 차·커피·도구·동아리 기본 정보 노트만 검색한다 (ADR-034). 자체 검색이
    # 갖춰진 곳에서는 부원도 웹 검색을 쓰고 (운하 2027-01-02), 그 밖에는 웹이 일반 답이
    # 된다. 부원의 질문도 다른 사람처럼 라우터를 지난다 (운하 2027-01-01). 부원이 보낸
    # 라우트는 선택으로 치지 않고, 라우터는 인수인계 결과를 지식 검색으로 바꾼다.
    if current.role == MEMBER:
        mode = body.mode
        if mode == "web" and not web_open_to({"role": current.role}):
            mode = "plain"
        body = body.model_copy(update={"mode": mode, "route": "auto"})
    # Daily budget first — cheap DB count (KST day, 2026-07-07: 20/day).
    # 일일 한도 먼저 — 값싼 DB 카운트 (KST 기준일, 2026-07-07 결정: 20회).
    # The limit may be the account's own number set by an admin (2026-12-08).
    # 한도는 관리자가 정한 계정 개인 숫자일 수 있다 (2026-12-08).
    quota = await quota_status(session, current)
    if quota.remaining == 0:
        raise ApiError(
            429,
            "daily_limit",
            f"오늘 질문 한도({quota.limit}회)를 초과했습니다. 내일 다시 이용해 주세요.",
        )
    if body.mode == "rag" and not _qdrant_ready():
        raise ApiError(503, "qdrant_down", "검색 시스템에 연결할 수 없습니다.")

    attachments = await _load_attachments(session, current.id, body.attachment_ids)
    user_memory = await _load_user_memory(session, current)

    # Resolve or create the session (webapp-plan §7).
    # 세션을 찾거나 새로 만든다 (webapp-plan §7).
    is_new = body.session_id is None
    if body.session_id is not None:
        chat = await session.get(ChatSession, body.session_id)
        # Foreign/deleted/missing all 404 — existence not revealed (§9).
        # 타인·삭제·미존재 전부 404 — 존재 비노출 (§9).
        if chat is None or chat.status == "deleted" or chat.user_id != current.id:
            raise ApiError(404, "not_found", "세션을 찾을 수 없습니다.")
        await _ensure_not_answering(session, chat.id)
    else:
        chat = ChatSession(
            user_id=current.id, title=body.query[:TITLE_CHARS], status="active", meta={}
        )
        session.add(chat)
        await session.flush()

    # Log the user turn and an empty answer row up front — the row shows the answer
    # in progress after a refresh. Masked, counters in the same transaction.
    # user 턴과 빈 답변 행을 먼저 기록 — 새로고침 뒤에도 행이 작성 중인 답을
    # 보여 준다. 마스킹 적용, 카운터는 같은 트랜잭션에서.
    now = datetime.now(UTC)
    # Local or paid for this turn, decided once from the user's recent answers (ADR-033).
    # 이번 턴을 로컬로 할지 유료로 할지 최근 답변으로 한 번 정한다 (ADR-033).
    decision = decide(await load_recent(session, current.id, now), now, current.role)
    if decision.started:
        log.info("paid_fallback_started", user_id=str(current.id), failures=decision.failures)
    user_seq = chat.message_count + 1
    # What the answer row says until the router's result replaces it: the picked
    # route's name, or "auto".
    # 라우터 결과가 덮어쓰기 전까지 답변 행에 적히는 값: 고른 라우트의 이름, 없으면
    # "auto".
    forced_route = _forced_route(body)
    route_value: str = body.route if body.mode == "rag" else str(forced_route)
    user_message = Message(
        session_id=chat.id,
        user_id=current.id,
        role="user",
        content=mask_pii(body.query),
        sequence_no=user_seq,
    )
    answer_row = Message(
        session_id=chat.id,
        user_id=None,
        role="assistant",
        content="",
        sequence_no=user_seq + 1,
        status="streaming",
        meta={"route": route_value, "stage": "routing", **decision.meta()},
    )
    session.add_all([user_message, answer_row])
    await session.flush()
    for attachment in attachments:
        attachment.session_id = chat.id
        attachment.message_id = user_message.id
    chat.message_count = user_seq + 1
    chat.attachment_count += len(attachments)
    chat.last_message_at = now
    await session.commit()
    # A new question in this chat cancels its follow-up chip generation.
    # 이 대화의 새 질문은 후속 질문 칩 생성을 취소한다.
    await cancel_follow_ups(chat.id)
    history = await _load_history(session, chat.id, user_seq)
    previous_document = await _load_previous_document(session, chat.id, user_seq)

    attachment_context = _attachment_context(attachments)
    graph_query = f"{body.query}\n\n{attachment_context}" if attachment_context else body.query
    state: State = {
        "query": graph_query,
        "question": body.query,
        "user": {"id": str(current.id), "email": current.email, "role": current.role},
        # Set every turn, even when empty: the session's graph checkpoint would otherwise
        # keep the last turn's values.
        # 비어 있어도 매 턴 넣는다: 아니면 세션의 그래프 체크포인트가 직전 턴 값을 남긴다.
        "user_memory": user_memory,
        "history": history,
        "previous_document": previous_document,
        "forced_route": forced_route,
        "answer_backend": decision.backend,
    }

    turn = Turn(
        session_id=chat.id,
        message_id=answer_row.id,
        user_id=current.id,
        question=body.query,
        route=route_value,
        is_new=is_new,
        state=state,
        decision=decision,
    )
    feed = start_turn(turn, graph, factory)

    async def events() -> AsyncIterator[dict[str, str]]:
        # Relay only: if the client goes away this stops, and the turn goes on.
        # 전달만 한다: 클라이언트가 떠나면 이것만 멈추고 턴은 계속된다.
        if is_new:
            yield {"event": "session", "data": json.dumps({"session_id": str(turn.session_id)})}
        while (event := await feed.get()) is not None:
            yield event

    return EventSourceResponse(events())
