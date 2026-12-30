"""Follow-up question chips for a finished answer (운하 결정 2026-12-19).

끝난 답의 후속 질문 칩 (운하 결정 2026-12-19).

A separate read-shaped call after the answer is shown: it never delays the answer.
Only the owner's completed knowledge or handover answer gets chips; the result is
stored in the answer's metadata so a reload returns it without calling the model again.

답이 표시된 뒤 따로 부르는 호출이라 답을 늦추지 않는다. 내 지식·인수인계 완료 답만
칩을 받고, 결과는 답 메타데이터에 저장해 새로고침 때는 모델을 다시 부르지 않는다.
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter
from sqlalchemy import select

from api.app.core.deps import CurrentUser, SessionDep
from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.db.models import ChatSession, Message
from api.app.llm.follow_ups import FOLLOW_UP_ROUTES, run_follow_ups
from api.app.schemas.follow_ups import FollowUpsOut

router = APIRouter(prefix="/messages", tags=["follow-ups"])
log = get_logger(__name__)


async def _owned_assistant(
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
    if message.role != "assistant":
        raise ApiError(
            422, "followups_not_allowed", "어시스턴트 메시지만 후속 질문을 만들 수 있습니다."
        )
    return message


async def _question_before_answer(session: SessionDep, answer: Message) -> str | None:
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


def _stored(value: Any) -> list[str] | None:
    if not isinstance(value, dict):
        return None
    raw = value.get("followups")
    if not isinstance(raw, list):
        return None
    return [item for item in raw if isinstance(item, str)]


@router.get("/{message_id}/followups")
async def get_follow_ups(
    message_id: uuid.UUID, current: CurrentUser, session: SessionDep
) -> FollowUpsOut:
    """Follow-up questions for my completed answer; [] when none apply.

    내 완료된 답의 후속 질문. 해당하지 않으면 빈 목록.
    """
    message = await _owned_assistant(message_id, current, session)
    meta = message.meta or {}
    stored = _stored(meta)
    if stored is not None:
        return FollowUpsOut(message_id=message.id, questions=stored)
    if message.status != "completed" or not message.content.strip():
        return FollowUpsOut(message_id=message.id, questions=[])
    if str(meta.get("route") or "") not in FOLLOW_UP_ROUTES:
        return FollowUpsOut(message_id=message.id, questions=[])
    question = await _question_before_answer(session, message)
    if not question:
        return FollowUpsOut(message_id=message.id, questions=[])

    questions = await run_follow_ups(message.session_id, question, message.content)
    if questions is None:
        # A new question in this session cancelled the generation.
        # 이 세션의 새 질문이 생성을 취소했다.
        return FollowUpsOut(message_id=message.id, questions=[])
    if not questions:
        return FollowUpsOut(message_id=message.id, questions=[])
    message.meta = {**meta, "followups": questions}
    await session.commit()
    return FollowUpsOut(message_id=message.id, questions=questions)
