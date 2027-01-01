"""Owner-only chat viewer: everyone else's chats, read only (2026-12-10).

운영자 전용 대화 보기: 다른 모든 사람의 대화, 읽기 전용 (2026-12-10).

Owner only, not the president: the privacy notice members agreed to says only
the operator can read other people's chats, to check errors and improve the
service (privacy-consent-modal.tsx). Each opened chat is logged by id only.

회장이 아니라 owner만: 부원이 동의한 개인정보 안내에 다른 사람의 대화는 운영자만
오류 확인·개선 목적으로 볼 수 있다고 적혀 있다 (privacy-consent-modal.tsx). 열어 본
대화는 id만 로그에 남긴다.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from sqlalchemy import ColumnElement, and_, exists, func, or_, select

from api.app.core.deps import OwnerUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.db.models import Attachment, ChatSession, Feedback, Message, User
from api.app.routes.admin_feedback import _citations, _sources, _text
from api.app.schemas.admin_chats import (
    ChatDetailOut,
    ChatListOut,
    ChatMessageOut,
    ChatSummaryOut,
)
from api.app.schemas.admin_feedback import FeedbackRaterOut

log = get_logger(__name__)

router = APIRouter(prefix="/admin/chats", tags=["admin"])


def _summary(chat: ChatSession, user: User) -> ChatSummaryOut:
    return ChatSummaryOut(
        id=chat.id,
        title=chat.title,
        status=chat.status,
        message_count=chat.message_count,
        created_at=chat.created_at,
        last_message_at=chat.last_message_at,
        user=FeedbackRaterOut(id=user.id, name=user.name, nickname=user.nickname, role=user.role),
    )


def _paid() -> ColumnElement[bool]:
    # A paid fallback answer: backend says so, or a Claude model name from before the field.
    # 유료 대체 답: backend가 그렇다고 하거나, 그 필드 이전의 Claude 모델 이름.
    # Coalesce so a missing key is "" not NULL; NOT NULL would drop old rows from "local".
    # 없는 키를 NULL이 아닌 ""로 — NOT NULL이면 옛 행이 "로컬"에서 빠진다.
    return or_(
        func.coalesce(Message.meta["backend"].as_string(), "") == "anthropic",
        func.coalesce(Message.meta["model_used"].as_string(), "").like("claude%"),
    )


def _answered_by(model: Literal["local", "paid"]) -> ColumnElement[bool]:
    """Chats with at least one answer from the local model, or from the paid fallback.

    로컬 모델 답이, 또는 유료 대체 답이 하나라도 있는 대화.

    "none" is the file-list answer, written without any model, so it counts as neither.
    "none"은 모델 없이 쓰는 자료 목록 답이라 어느 쪽에도 넣지 않는다.
    """
    used = Message.meta["model_used"].as_string()
    which = (
        _paid() if model == "paid" else and_(used.is_not(None), used.not_in(["", "none"]), ~_paid())
    )
    return exists().where(
        Message.session_id == ChatSession.id,
        Message.role == "assistant",
        Message.deleted_at.is_(None),
        which,
    )


def _matches(q: str) -> ColumnElement[bool]:
    # Title or any visible message, case-insensitive; % and _ are taken literally.
    # 제목이나 보이는 메시지 어디든, 대소문자 무시. %와 _는 글자 그대로.
    return or_(
        ChatSession.title.icontains(q, autoescape=True),
        exists().where(
            Message.session_id == ChatSession.id,
            Message.deleted_at.is_(None),
            Message.content.icontains(q, autoescape=True),
        ),
    )


@router.get("")
async def list_chats(
    current: OwnerUser,
    session: SessionDep,
    user_id: Annotated[uuid.UUID | None, Query()] = None,
    include_deleted: Annotated[bool, Query()] = False,
    q: Annotated[str | None, Query(max_length=100)] = None,
    model: Annotated[Literal["local", "paid"] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ChatListOut:
    """Chats, most recently active first; narrowed by person, text and answering model.

    대화 목록, 최근 활동 순. 사람·글·답한 모델로 좁힌다.
    """
    # The viewer's own chats are still saved, but left out here (운하 2027-01-02).
    # 보는 사람 본인의 대화는 그대로 저장되지만 여기서는 뺀다 (운하 2027-01-02).
    query = (
        select(ChatSession, User)
        .join(User, ChatSession.user_id == User.id)
        .where(ChatSession.user_id != current.id)
    )
    if user_id is not None:
        query = query.where(ChatSession.user_id == user_id)
    if not include_deleted:
        query = query.where(ChatSession.status != "deleted")
    if q and (q := q.strip()):
        query = query.where(_matches(q))
    if model is not None:
        query = query.where(_answered_by(model))
    total = (await session.execute(select(func.count()).select_from(query.subquery()))).scalar_one()
    rows = (
        await session.execute(
            query.order_by(
                func.coalesce(ChatSession.last_message_at, ChatSession.created_at).desc(),
                ChatSession.id,
            )
            .limit(limit)
            .offset(offset)
        )
    ).all()
    return ChatListOut(items=[_summary(chat, user) for chat, user in rows], total=total)


@router.get("/{chat_id}")
async def get_chat(chat_id: uuid.UUID, current: OwnerUser, session: SessionDep) -> ChatDetailOut:
    """One chat's messages in order, with ratings, sources and attachment names.

    대화 하나의 메시지를 순서대로 — 평가, 근거 자료, 첨부 이름과 함께.
    """
    found = (
        await session.execute(
            select(ChatSession, User)
            .join(User, ChatSession.user_id == User.id)
            .where(ChatSession.id == chat_id)
        )
    ).one_or_none()
    if found is None:
        raise ApiError(404, "chat_not_found", "대화를 찾을 수 없습니다.")
    chat, user = found
    log.info("admin chat viewed", chat=str(chat.id), by=str(current.id))

    messages = list(
        (
            await session.execute(
                select(Message)
                .where(Message.session_id == chat.id, Message.deleted_at.is_(None))
                .order_by(Message.sequence_no)
            )
        ).scalars()
    )
    ids = [message.id for message in messages]
    ratings = {
        feedback.message_id: feedback
        for feedback in (
            await session.execute(select(Feedback).where(Feedback.message_id.in_(ids)))
        ).scalars()
    }
    files: dict[uuid.UUID, list[str]] = {}
    for message_id, name in (
        await session.execute(
            select(Attachment.message_id, Attachment.original_filename)
            .where(Attachment.message_id.in_(ids))
            .order_by(Attachment.created_at)
        )
    ).all():
        if message_id is not None:
            files.setdefault(message_id, []).append(name)

    out = []
    for message in messages:
        meta = message.meta or {}
        feedback = ratings.get(message.id)
        out.append(
            ChatMessageOut(
                id=message.id,
                role=message.role,
                content=message.content,
                status=message.status,
                created_at=message.created_at,
                route=_text(meta, "route"),
                backend=_text(meta, "backend"),
                model=_text(meta, "model_used"),
                sources=_sources(meta),
                citations=_citations(meta),
                attachments=files.get(message.id, []),
                rating=None if feedback is None else (1 if feedback.rating > 0 else -1),
                rating_comment=None if feedback is None else feedback.comment,
            )
        )
    return ChatDetailOut(chat=_summary(chat, user), messages=out)
