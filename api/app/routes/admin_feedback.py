"""Owner-only feedback viewer: rated answers with their questions (2026-12-10).

운영자 전용 피드백 보기: 평가된 답과 그 질문 (2026-12-10).

Owner only, not the president: the privacy notice members agreed to says only
the operator can read other people's chats (privacy-consent-modal.tsx).

회장이 아니라 owner만: 부원이 동의한 개인정보 안내에 다른 사람의 대화는 운영자만
볼 수 있다고 적혀 있다 (privacy-consent-modal.tsx).
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from api.app.core.deps import OwnerUser, SessionDep
from api.app.db.models import ChatSession, Feedback, Message, User
from api.app.schemas.admin_feedback import FeedbackItemOut, FeedbackListOut, FeedbackRaterOut

router = APIRouter(prefix="/admin/feedback", tags=["admin"])


def _sources(meta: dict[str, Any]) -> list[str]:
    seen: list[str] = []
    for citation in meta.get("citations") or []:
        if not isinstance(citation, dict):
            continue
        name = citation.get("source_file") or citation.get("title") or citation.get("url")
        if isinstance(name, str) and name and name not in seen:
            seen.append(name)
    return seen


def _text(meta: dict[str, Any], key: str) -> str | None:
    value = meta.get(key)
    return value if isinstance(value, str) and value else None


async def _question(session: SessionDep, answer: Message) -> str | None:
    # parent_message_id is never filled, so the question is the last user turn before it.
    # parent_message_id는 채워지지 않으므로 질문은 답 앞의 마지막 사용자 턴이다.
    return (
        await session.execute(
            select(Message.content)
            .where(
                Message.session_id == answer.session_id,
                Message.role == "user",
                Message.sequence_no < answer.sequence_no,
                Message.deleted_at.is_(None),
            )
            .order_by(Message.sequence_no.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


@router.get("")
async def list_feedback(
    current: OwnerUser,
    session: SessionDep,
    rating: Annotated[Literal["up", "down"] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> FeedbackListOut:
    """Rated answers, newest rating first; deleted answers and chats are left out.

    평가된 답, 최근 평가 순. 지워진 답·대화는 뺀다.
    """
    visible = (
        select(Feedback, Message, User)
        .join(Message, Feedback.message_id == Message.id)
        .join(ChatSession, Message.session_id == ChatSession.id)
        .join(User, Feedback.user_id == User.id)
        .where(Message.deleted_at.is_(None), ChatSession.status != "deleted")
    )
    counts = dict(
        (
            await session.execute(
                select(Feedback.rating, func.count())
                .join(Message, Feedback.message_id == Message.id)
                .join(ChatSession, Message.session_id == ChatSession.id)
                .where(Message.deleted_at.is_(None), ChatSession.status != "deleted")
                .group_by(Feedback.rating)
            )
        )
        .tuples()
        .all()
    )
    wanted = {None: None, "up": 1, "down": -1}[rating]
    query = visible if wanted is None else visible.where(Feedback.rating == wanted)
    rows = (
        await session.execute(
            query.order_by(Feedback.created_at.desc(), Feedback.id).limit(limit).offset(offset)
        )
    ).all()

    items = []
    for feedback, message, rater in rows:
        meta = message.meta or {}
        items.append(
            FeedbackItemOut(
                id=feedback.id,
                rating=1 if feedback.rating > 0 else -1,
                comment=feedback.comment,
                rated_at=feedback.created_at,
                rater=FeedbackRaterOut(
                    id=rater.id, name=rater.name, nickname=rater.nickname, role=rater.role
                ),
                session_id=message.session_id,
                message_id=message.id,
                question=await _question(session, message),
                answer=message.content,
                answer_status=message.status,
                answered_at=message.created_at,
                route=_text(meta, "route"),
                backend=_text(meta, "backend"),
                model=_text(meta, "model_used"),
                sources=_sources(meta),
            )
        )
    up, down = counts.get(1, 0), counts.get(-1, 0)
    return FeedbackListOut(
        items=items,
        total={None: up + down, "up": up, "down": down}[rating],
        thumbs_up=up,
        thumbs_down=down,
    )
