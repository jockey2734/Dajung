"""Owner-only feedback viewer: rated answers with their questions (2026-12-10).

운영자 전용 피드백 보기: 평가된 답과 그 질문 (2026-12-10).

Owner only, not the president: the privacy notice members agreed to says only
the operator can read other people's chats (privacy-consent-modal.tsx).

회장이 아니라 owner만: 부원이 동의한 개인정보 안내에 다른 사람의 대화는 운영자만
볼 수 있다고 적혀 있다 (privacy-consent-modal.tsx).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from api.app.core.deps import OwnerUser, SessionDep
from api.app.core.errors import ApiError
from api.app.db.models import ChatSession, CitationFeedback, Feedback, Message, User
from api.app.schemas.admin_feedback import (
    CitationFeedbackEntryOut,
    CitationFeedbackGroupOut,
    CitationFeedbackListOut,
    FeedbackCitationOut,
    FeedbackItemOut,
    FeedbackListOut,
    FeedbackRaterOut,
    FeedbackResolveOut,
    FeedbackResolveRequest,
)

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


def _citations(meta: dict[str, Any]) -> list[FeedbackCitationOut]:
    """Citations as stored, kept in order; anything malformed is skipped.

    저장된 그대로의 인용, 순서 유지. 모양이 틀린 것은 건너뛴다.
    """
    out: list[FeedbackCitationOut] = []
    for citation in meta.get("citations") or []:
        if not isinstance(citation, dict):
            continue
        # Rows from before the kind field are document citations.
        # kind 필드 이전 행은 문서 인용이다.
        kind: Literal["doc", "web"] = "web" if citation.get("kind") == "web" else "doc"
        marker = citation.get("marker")
        out.append(
            FeedbackCitationOut(
                kind=kind,
                marker=marker if isinstance(marker, int) else None,
                **{
                    key: value
                    for key in (
                        "source_file",
                        "locator",
                        "category",
                        "semester",
                        "snippet",
                        "title",
                        "url",
                    )
                    if isinstance(value := citation.get(key), str)
                },
            )
        )
    return out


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
    # 미처리만 보기 (2026-12-13): 👎 not yet marked as dealt with.
    # 미처리만 보기 (2026-12-13): 아직 처리 표시가 없는 👎.
    unresolved: Annotated[bool, Query()] = False,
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
    unresolved_down = (
        await session.execute(
            select(func.count())
            .select_from(Feedback)
            .join(Message, Feedback.message_id == Message.id)
            .join(ChatSession, Message.session_id == ChatSession.id)
            .where(
                Message.deleted_at.is_(None),
                ChatSession.status != "deleted",
                Feedback.rating == -1,
                Feedback.resolved_at.is_(None),
            )
        )
    ).scalar_one()
    wanted = {None: None, "up": 1, "down": -1}[rating]
    query = visible if wanted is None else visible.where(Feedback.rating == wanted)
    if unresolved:
        query = query.where(Feedback.rating == -1, Feedback.resolved_at.is_(None))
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
                citations=_citations(meta),
                resolved_at=feedback.resolved_at,
            )
        )
    up, down = counts.get(1, 0), counts.get(-1, 0)
    total = {None: up + down, "up": up, "down": down}[rating]
    if unresolved:
        # Only 👎 can be unresolved, whatever the rating filter says.
        # 미처리는 👎뿐이다. 평가 필터와 상관없다.
        total = 0 if rating == "up" else unresolved_down
    return FeedbackListOut(
        items=items,
        total=total,
        thumbs_up=up,
        thumbs_down=down,
        unresolved_down=unresolved_down,
    )


UNKNOWN_SOURCE = "알 수 없는 자료"


def _doc_citation_for(meta: dict[str, Any], marker: int) -> dict[str, Any] | None:
    for citation in meta.get("citations") or []:
        if not isinstance(citation, dict) or citation.get("kind") == "web":
            continue
        if citation.get("marker") == marker:
            return citation
    return None


def _citation_str(citation: dict[str, Any] | None, key: str) -> str | None:
    if citation is None:
        return None
    value = citation.get(key)
    return value if isinstance(value, str) and value else None


@router.get("/citations")
async def list_citation_feedback(
    current: OwnerUser, session: SessionDep
) -> CitationFeedbackListOut:
    """Owner-only “안 맞아요” marks grouped by source file, most marked first.

    운영자 전용 “안 맞아요” 표시. 자료 파일별로 묶고 신고가 많은 자료가 먼저다.
    """
    rows = (
        await session.execute(
            select(CitationFeedback, Message, User)
            .join(Message, CitationFeedback.message_id == Message.id)
            .join(ChatSession, Message.session_id == ChatSession.id)
            .join(User, CitationFeedback.user_id == User.id)
            .where(Message.deleted_at.is_(None), ChatSession.status != "deleted")
            .order_by(CitationFeedback.created_at.desc(), CitationFeedback.id)
        )
    ).all()
    grouped: dict[str, list[CitationFeedbackEntryOut]] = {}
    for mark, message, rater in rows:
        meta = message.meta or {}
        citation = _doc_citation_for(meta, mark.marker)
        source_file = _citation_str(citation, "source_file") or UNKNOWN_SOURCE
        entry = CitationFeedbackEntryOut(
            id=mark.id,
            marker=mark.marker,
            source_file=source_file,
            locator=_citation_str(citation, "locator"),
            category=_citation_str(citation, "category"),
            semester=_citation_str(citation, "semester"),
            snippet=_citation_str(citation, "snippet"),
            marked_at=mark.created_at,
            rater=FeedbackRaterOut(
                id=rater.id, name=rater.name, nickname=rater.nickname, role=rater.role
            ),
            session_id=message.session_id,
            message_id=message.id,
            question=await _question(session, message),
            answer=message.content,
        )
        grouped.setdefault(source_file, []).append(entry)
    groups = [
        CitationFeedbackGroupOut(source_file=name, count=len(entries), entries=entries)
        for name, entries in grouped.items()
    ]
    groups.sort(key=lambda group: (-group.count, group.source_file))
    return CitationFeedbackListOut(groups=groups, total=sum(group.count for group in groups))


@router.put("/{feedback_id}/resolved")
async def set_resolved(
    feedback_id: uuid.UUID,
    body: FeedbackResolveRequest,
    current: OwnerUser,
    session: SessionDep,
) -> FeedbackResolveOut:
    """Mark a 👎 as dealt with, or back to 미처리 (2026-12-13).

    👎를 처리 완료로, 또는 다시 미처리로 표시한다 (2026-12-13).
    """
    feedback = await session.get(Feedback, feedback_id)
    if feedback is None:
        raise ApiError(404, "feedback_not_found", "피드백을 찾을 수 없습니다.")
    if feedback.rating != -1:
        raise ApiError(422, "feedback_not_down", "👎 피드백만 처리 표시를 할 수 있습니다.")
    feedback.resolved_at = datetime.now(UTC) if body.resolved else None
    feedback.resolved_by = current.id if body.resolved else None
    await session.commit()
    return FeedbackResolveOut(id=feedback.id, resolved_at=feedback.resolved_at)
