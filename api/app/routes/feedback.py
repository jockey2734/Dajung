"""Per-user thumbs-up/down feedback for assistant messages.

어시스턴트 메시지에 대한 사용자별 좋아요·싫어요 피드백.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Path
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from api.app.core.deps import CurrentUser, SessionDep
from api.app.core.errors import ApiError
from api.app.db.models import ChatSession, CitationFeedback, Feedback, Message
from api.app.schemas.feedback import CitationFeedbackOut, FeedbackRequest, FeedbackResponse

router = APIRouter(prefix="/messages", tags=["feedback"])


async def _owned_message(
    message_id: uuid.UUID, current: CurrentUser, session: SessionDep
) -> Message:
    message = (
        await session.execute(
            select(Message)
            .join(ChatSession, Message.session_id == ChatSession.id)
            .where(
                Message.id == message_id,
                Message.deleted_at.is_(None),
                ChatSession.user_id == current.id,
                ChatSession.status != "deleted",
            )
        )
    ).scalar_one_or_none()
    if message is None:
        raise ApiError(404, "not_found", "메시지를 찾을 수 없습니다.")
    return message


def _require_assistant(message: Message) -> None:
    if message.role != "assistant":
        raise ApiError(
            422,
            "feedback_not_allowed",
            "어시스턴트 메시지만 평가할 수 있습니다.",
        )


async def _find_feedback(
    message_id: uuid.UUID, current: CurrentUser, session: SessionDep
) -> Feedback | None:
    return (
        await session.execute(
            select(Feedback).where(
                Feedback.message_id == message_id,
                Feedback.user_id == current.id,
            )
        )
    ).scalar_one_or_none()


def _update(existing: Feedback, body: FeedbackRequest) -> None:
    # Changed feedback goes back to 미처리 so the operator looks again (2026-12-13).
    # 바뀐 피드백은 미처리로 돌아가 운영자가 다시 본다 (2026-12-13).
    if (existing.rating, existing.comment) != (body.rating, body.comment):
        existing.resolved_at = None
        existing.resolved_by = None
    existing.rating = body.rating
    existing.comment = body.comment


async def _save_feedback(
    message_id: uuid.UUID,
    body: FeedbackRequest,
    current: CurrentUser,
    session: SessionDep,
) -> None:
    existing = await _find_feedback(message_id, current, session)
    if existing is not None:
        _update(existing, body)
        await session.commit()
        return

    session.add(
        Feedback(
            message_id=message_id,
            user_id=current.id,
            rating=body.rating,
            comment=body.comment,
        )
    )
    try:
        await session.commit()
    except IntegrityError:
        # A concurrent first write may win the unique constraint. Retry as update.
        # 동시 최초 작성이 unique 제약을 먼저 선점할 수 있어 update로 재시도한다.
        await session.rollback()
        existing = await _find_feedback(message_id, current, session)
        if existing is None:
            raise
        _update(existing, body)
        await session.commit()


@router.put("/{message_id}/feedback")
async def put_feedback(
    message_id: uuid.UUID,
    body: FeedbackRequest,
    current: CurrentUser,
    session: SessionDep,
) -> FeedbackResponse:
    message = await _owned_message(message_id, current, session)
    _require_assistant(message)
    await _save_feedback(message.id, body, current, session)
    return FeedbackResponse(
        message_id=message.id,
        rating=body.rating,
        comment=body.comment,
    )


@router.delete("/{message_id}/feedback", status_code=204)
async def delete_feedback(
    message_id: uuid.UUID,
    current: CurrentUser,
    session: SessionDep,
) -> None:
    message = await _owned_message(message_id, current, session)
    _require_assistant(message)
    existing = await _find_feedback(message.id, current, session)
    if existing is None:
        raise ApiError(404, "not_found", "피드백을 찾을 수 없습니다.")
    await session.delete(existing)
    await session.commit()


def _doc_citation_markers(message: Message) -> set[int]:
    # Older persisted rows have no kind; treat them as document citations.
    # 예전 저장 행에는 kind가 없다. 문서 인용으로 본다.
    meta = message.meta or {}
    citations = meta.get("citations")
    if not isinstance(citations, list):
        return set()
    markers: set[int] = set()
    for citation in citations:
        if not isinstance(citation, dict):
            continue
        if citation.get("kind") == "web":
            continue
        marker = citation.get("marker")
        if isinstance(marker, int) and marker > 0 and citation.get("source_file"):
            markers.add(marker)
    return markers


def _require_citation(message: Message, marker: int) -> None:
    if marker not in _doc_citation_markers(message):
        raise ApiError(422, "citation_not_found", "이 답에 없는 근거입니다.")


async def _find_citation_feedback(
    message_id: uuid.UUID, user_id: uuid.UUID, marker: int, session: SessionDep
) -> CitationFeedback | None:
    return (
        await session.execute(
            select(CitationFeedback).where(
                CitationFeedback.message_id == message_id,
                CitationFeedback.user_id == user_id,
                CitationFeedback.marker == marker,
            )
        )
    ).scalar_one_or_none()


@router.put("/{message_id}/citations/{marker}/feedback")
async def put_citation_feedback(
    message_id: uuid.UUID,
    marker: Annotated[int, Path(ge=1)],
    current: CurrentUser,
    session: SessionDep,
) -> CitationFeedbackOut:
    """Mark one document citation of my answer as wrong (idempotent).

    내 답의 문서 인용 하나를 "안 맞아요"로 표시한다 (여러 번 눌러도 같다).
    """
    message = await _owned_message(message_id, current, session)
    _require_assistant(message)
    _require_citation(message, marker)
    existing = await _find_citation_feedback(message.id, current.id, marker, session)
    if existing is None:
        session.add(
            CitationFeedback(
                message_id=message.id,
                user_id=current.id,
                marker=marker,
                created_at=datetime.now(UTC),
            )
        )
        try:
            await session.commit()
        except IntegrityError:
            # A concurrent first mark won the unique constraint: the mark exists.
            # 동시에 처음 누른 표시가 unique 제약을 먼저 차지했다: 표시는 있다.
            await session.rollback()
    return CitationFeedbackOut(message_id=message.id, marker=marker)


@router.delete("/{message_id}/citations/{marker}/feedback", status_code=204)
async def delete_citation_feedback(
    message_id: uuid.UUID,
    marker: Annotated[int, Path(ge=1)],
    current: CurrentUser,
    session: SessionDep,
) -> None:
    """Undo my “this citation is wrong” mark.

    내 "안 맞아요" 표시를 되돌린다.
    """
    message = await _owned_message(message_id, current, session)
    _require_assistant(message)
    _require_citation(message, marker)
    existing = await _find_citation_feedback(message.id, current.id, marker, session)
    if existing is None:
        raise ApiError(404, "not_found", "표시를 찾을 수 없습니다.")
    await session.delete(existing)
    await session.commit()
