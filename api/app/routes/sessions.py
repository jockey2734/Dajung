"""Session history endpoints — sidebar list, detail, rename, soft delete.

세션 이력 엔드포인트 — 사이드바 목록·상세·이름 바꾸기·soft delete.
Contract: webapp-plan §7. Others' resources → 404 (serving-plan §9).
계약: webapp-plan §7. 타인 자원 → 404 (serving-plan §9).
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Literal, cast

from fastapi import APIRouter, Query, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse
from sqlalchemy import Select, and_, select

from api.app import created_files
from api.app.core.clock import now_kst
from api.app.core.deps import CurrentUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.quota import remaining_today
from api.app.db.models import ChatSession, CitationFeedback, Feedback, Message
from api.app.export_conversations import (
    build_export_markdown,
    export_filename,
    export_turns,
    is_exportable,
)
from api.app.export_docx import DOCX_MEDIA_TYPE, build_export_docx
from api.app.export_pdf import PDF_MEDIA_TYPE, build_export_pdf
from api.app.jobs.answer_turn import stale_before
from api.app.routes.files import NO_STORE_HEADERS, file_response
from api.app.schemas.chat import (
    ExportFormat,
    MessageExportRequest,
    MessageOut,
    SessionDetailResponse,
    SessionExportRequest,
    SessionListResponse,
    SessionRename,
    SessionSummary,
    SessionTitleOut,
)

router = APIRouter(prefix="/sessions", tags=["sessions"])


async def _owned_session(
    session_id: uuid.UUID, current: CurrentUser, session: SessionDep
) -> ChatSession:
    chat = await session.get(ChatSession, session_id)
    # Foreign, deleted, and missing sessions are indistinguishable — 404,
    # never 403: existence is not revealed (serving-plan §9, 2026-07-08).
    # 타인·삭제·미존재 세션은 구분 불가 — 403이 아니라 404. 존재를 노출하지
    # 않는다 (serving-plan §9, 2026-07-08).
    if chat is None or chat.status == "deleted" or chat.user_id != current.id:
        raise ApiError(404, "not_found", "세션을 찾을 수 없습니다.")
    return chat


def _live_answers() -> Select[tuple[uuid.UUID, uuid.UUID]]:
    """Answer rows still being written: streaming and not yet stale.

    아직 작성 중인 답변 행: streaming이면서 오래되지 않은 것.
    """
    return select(Message.session_id, Message.id).where(
        Message.role == "assistant",
        Message.status == "streaming",
        Message.created_at >= stale_before(),
    )


def _shown_status(message: Message, live: set[uuid.UUID]) -> str:
    # A stale streaming row will never finish; the page should offer a retry.
    # 오래된 streaming 행은 끝나지 않는다. 화면은 다시 묻기를 보여 줘야 한다.
    if message.status == "streaming" and message.id not in live:
        return "failed"
    return message.status


@router.get("")
async def list_sessions(current: CurrentUser, session: SessionDep) -> SessionListResponse:
    rows = (
        (
            await session.execute(
                select(ChatSession)
                .where(ChatSession.user_id == current.id, ChatSession.status != "deleted")
                .order_by(ChatSession.last_message_at.desc().nulls_last())
            )
        )
        .scalars()
        .all()
    )
    ids = [row.id for row in rows]
    live = await session.execute(_live_answers().where(Message.session_id.in_(ids)))
    answering = {session_id for session_id, _ in live.all()}
    return SessionListResponse(
        remaining=await remaining_today(session, current),
        sessions=[
            SessionSummary(
                id=row.id,
                title=row.title,
                last_message_at=row.last_message_at,
                message_count=row.message_count,
                answering=row.id in answering,
            )
            for row in rows
        ],
    )


@router.get("/{session_id}")
async def get_session_detail(
    session_id: uuid.UUID, current: CurrentUser, session: SessionDep
) -> SessionDetailResponse:
    chat = await _owned_session(session_id, current, session)
    rows = (
        await session.execute(
            select(Message, Feedback.rating)
            .outerjoin(
                Feedback,
                and_(
                    Feedback.message_id == Message.id,
                    Feedback.user_id == current.id,
                ),
            )
            .where(Message.session_id == chat.id, Message.deleted_at.is_(None))
            .order_by(Message.sequence_no)
        )
    ).all()
    live_rows = await session.execute(_live_answers().where(Message.session_id == chat.id))
    live = {message_id for _, message_id in live_rows.all()}
    message_ids = [message.id for message, _ in rows if message.role in ("user", "assistant")]
    marked_rows = (
        (
            await session.execute(
                select(CitationFeedback.message_id, CitationFeedback.marker).where(
                    CitationFeedback.user_id == current.id,
                    CitationFeedback.message_id.in_(message_ids),
                )
            )
        ).all()
        if message_ids
        else []
    )
    marked: dict[uuid.UUID, list[int]] = {}
    for marked_message_id, marked_marker in marked_rows:
        marked.setdefault(marked_message_id, []).append(marked_marker)
    return SessionDetailResponse(
        id=chat.id,
        title=chat.title,
        messages=[
            MessageOut(
                id=message.id,
                role=message.role,
                content=message.content,
                status=_shown_status(message, live),
                metadata=message.meta,
                created_at=message.created_at,
                my_feedback=cast(Literal[-1, 1] | None, my_feedback),
                citation_feedback_markers=sorted(marked.get(message.id, [])),
            )
            for message, my_feedback in rows
            if message.role in ("user", "assistant")
        ],
    )


async def _export_response(
    conversations: Sequence[tuple[str, Sequence[Message]]], file_format: ExportFormat
) -> Response:
    """The download for these conversations in the asked format (운하 2027-01-01).

    이 대화들을 요청한 형식의 내려받기로 만든다 (운하 2027-01-01).
    """
    # The Korean date: UTC gave chats exported before 9 a.m. KST yesterday's date.
    # 한국 날짜: UTC로는 오전 9시 전에 내보낸 대화에 전날 날짜가 붙었다.
    exported_on = now_kst().strftime("%Y-%m-%d")
    filename = export_filename(len(conversations), exported_on, file_format)
    content: str | bytes
    if file_format == "md":
        content = build_export_markdown(conversations, exported_on)
        media_type = "text/markdown; charset=utf-8"
    else:
        # Building a Word or PDF file is CPU work, so it runs off the event loop, on
        # plain values rather than database rows.
        # Word나 PDF 파일 만들기는 CPU 작업이라 이벤트 루프 밖에서 돌린다. DB 행이 아니라
        # 값만 넘긴다.
        turns = [(title, export_turns(messages)) for title, messages in conversations]
        if file_format == "docx":
            content = await run_in_threadpool(build_export_docx, turns, exported_on)
            media_type = DOCX_MEDIA_TYPE
        else:
            content = await run_in_threadpool(build_export_pdf, turns, exported_on)
            media_type = PDF_MEDIA_TYPE
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/export")
async def export_sessions(
    body: SessionExportRequest, current: CurrentUser, session: SessionDep
) -> Response:
    """Download my selected conversations as one Markdown, Word or PDF file.

    내가 고른 대화들을 Markdown, Word, PDF 가운데 한 가지 파일 하나로 내려받는다.
    """
    requested = list(dict.fromkeys(body.session_ids))
    chats = (
        (
            await session.execute(
                select(ChatSession).where(
                    ChatSession.id.in_(requested),
                    ChatSession.user_id == current.id,
                    ChatSession.status != "deleted",
                )
            )
        )
        .scalars()
        .all()
    )
    if len(chats) != len(requested):
        raise ApiError(404, "not_found", "대화를 찾을 수 없습니다.")
    by_id = {chat.id: chat for chat in chats}
    rows = (
        (
            await session.execute(
                select(Message)
                .where(Message.session_id.in_(requested), Message.deleted_at.is_(None))
                .order_by(Message.session_id, Message.sequence_no)
            )
        )
        .scalars()
        .all()
    )
    grouped: dict[uuid.UUID, list[Message]] = {session_id: [] for session_id in requested}
    for row in rows:
        grouped[row.session_id].append(row)
    return await _export_response(
        [(by_id[session_id].title, grouped[session_id]) for session_id in requested],
        body.format,
    )


@router.post("/{session_id}/export")
async def export_messages(
    session_id: uuid.UUID, body: MessageExportRequest, current: CurrentUser, session: SessionDep
) -> Response:
    """Download the messages I picked in one conversation as one file.

    대화 하나에서 내가 고른 메시지들을 파일 하나로 내려받는다
    (운하 2027-01-01).
    """
    chat = await _owned_session(session_id, current, session)
    requested = set(body.message_ids)
    rows = (
        (
            await session.execute(
                select(Message)
                .where(Message.session_id == chat.id, Message.id.in_(requested))
                # The file follows the conversation, whatever order the ids came in.
                # 파일은 id가 온 순서와 상관없이 대화 순서를 따른다.
                .order_by(Message.sequence_no)
            )
        )
        .scalars()
        .all()
    )
    # Every picked id must be a finished text turn of this conversation. Another
    # conversation's message, a deleted one, and an answer that failed or is still
    # being written all look the same as a missing one: 404.
    # 고른 id는 모두 이 대화의 끝난 글 턴이어야 한다. 다른 대화의 메시지, 지운 메시지,
    # 실패했거나 아직 쓰는 답은 없는 것과 구분하지 않는다: 404.
    if len(rows) != len(requested) or not all(is_exportable(row) for row in rows):
        raise ApiError(404, "not_found", "메시지를 찾을 수 없습니다.")
    return await _export_response([(chat.title, rows)], body.format)


@router.patch("/{session_id}")
async def rename_session(
    session_id: uuid.UUID, body: SessionRename, current: CurrentUser, session: SessionDep
) -> SessionTitleOut:
    chat = await _owned_session(session_id, current, session)
    chat.title = body.title
    # Marks the name as the user's, so the first answer's auto title leaves it alone.
    # 사용자가 지은 이름이라고 표시해, 첫 답의 자동 제목이 덮어쓰지 않게 한다.
    chat.meta = {**chat.meta, "title_by": "user"}
    chat.updated_at = datetime.now(UTC)
    await session.commit()
    return SessionTitleOut(id=chat.id, title=chat.title)


@router.delete("/{session_id}", status_code=204)
async def delete_session(session_id: uuid.UUID, current: CurrentUser, session: SessionDep) -> None:
    chat = await _owned_session(session_id, current, session)
    # Soft delete (webapp-plan §7) — history stays for owner-side analysis.
    # soft delete (webapp-plan §7) — 기록은 owner 분석용으로 남는다.
    chat.status = "deleted"
    chat.updated_at = datetime.now(UTC)
    await session.commit()


@router.get("/{session_id}/messages/{message_id}/file", response_model=None)
async def download_created_file(
    session_id: uuid.UUID,
    message_id: uuid.UUID,
    current: CurrentUser,
    session: SessionDep,
    file_format: Literal["docx", "pdf", "md"] = Query("docx", alias="format"),
) -> FileResponse | PlainTextResponse:
    """A file made in one of my answers: Word or PDF to keep, Markdown for the preview.

    내 답에서 만든 파일: 받을 때는 Word나 PDF, 미리 보기에는 Markdown.
    Only through my own conversation. Once the conversation or the message is deleted
    the file can no longer be seen or taken (운하 2027-01-01); it stays in the archive.
    내 대화를 거쳐서만 받는다. 대화나 메시지를 지우면 파일을 더는 보지도 받지도 못한다
    (운하 2027-01-01). 파일은 아카이브에 남는다.
    """
    chat = await _owned_session(session_id, current, session)
    message = await session.get(Message, message_id)
    missing = ApiError(404, "not_found", "파일을 찾을 수 없습니다.")
    if message is None or message.session_id != chat.id or message.deleted_at is not None:
        raise missing
    record = message.meta.get("created_file")
    if not isinstance(record, dict):
        raise missing
    if file_format == "md":
        preview = await run_in_threadpool(created_files.preview_markdown, record)
        if preview is None:
            raise missing
        return PlainTextResponse(
            preview, media_type="text/markdown; charset=utf-8", headers=NO_STORE_HEADERS
        )
    path = created_files.stored_path(record, file_format)
    if path is None:
        raise missing
    title = str(record.get("title", created_files.DEFAULT_TITLE))
    return file_response(path, created_files.download_name(title, file_format))
