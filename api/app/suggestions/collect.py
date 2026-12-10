"""Gather the weekly inputs for note suggestions (note-suggestions design §2).

노트 제안의 주간 재료를 모은다 (노트 제안 설계 §2).
Three sources, and nothing else:
- staff_chat: questions and answers in executive (owner, president, staff) chats;
- feedback: any account's 👎 that carries a written reason, with its question and answer;
- no_evidence: executive answers that found no club material (meta.offer set).
Normal members' chats are never read unless they wrote a 👎 reason themselves.
세 가지 재료만:
- staff_chat: 집행부(owner·회장·집행부) 대화의 질문과 답
- feedback: 모든 계정의 👎 중 이유를 쓴 것, 그 질문과 답
- no_evidence: 동아리 자료를 찾지 못한 집행부 답 (meta.offer 있음)
일반 부원 대화는 스스로 👎 이유를 쓴 경우가 아니면 읽지 않는다.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.core.roles import is_executive
from api.app.db.models import ChatSession, Feedback, Message, PrivacyConsent, User

SourceKind = Literal["staff_chat", "feedback", "no_evidence"]


@dataclass(frozen=True)
class Turn:
    """One answered question and why it was picked.

    답이 달린 질문 하나와 뽑힌 이유.
    """

    source_kind: SourceKind
    question: str
    answer: str
    answer_id: uuid.UUID
    question_id: uuid.UUID | None
    # The 👎 reason, feedback turns only.
    # 👎 이유 — feedback 턴만.
    comment: str | None = None


async def _question(session: AsyncSession, answer: Message) -> Message | None:
    # parent_message_id is never filled, so the question is the last user turn before it.
    # parent_message_id는 채워지지 않으므로 질문은 답 앞의 마지막 사용자 턴이다.
    return (
        await session.execute(
            select(Message)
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


def _consented(consent_version: str | None):  # type: ignore[no-untyped-def]
    """Join clause: the chat owner agreed to this notice version before the answer.

    조인 조건: 대화 주인이 답보다 먼저 이 동의문 판에 동의했다.
    """
    return and_(
        PrivacyConsent.user_id == ChatSession.user_id,
        PrivacyConsent.version == consent_version,
        PrivacyConsent.created_at <= Message.created_at,
    )


async def collect_turns(
    session: AsyncSession, *, since: datetime, consent_version: str | None
) -> list[Turn]:
    """Every input turn answered since `since`, oldest first.

    `since` 이후 답이 달린 모든 재료 턴, 오래된 순.
    consent_version=None reads chats regardless of consent — only the owner's
    dry-run uses that, and it stores nothing (design §11.3).
    consent_version=None이면 동의와 관계없이 읽는다 — owner의 dry-run만 쓰고,
    아무것도 저장하지 않는다 (설계 §11.3).
    """
    answered = (
        select(Message, User)
        .join(ChatSession, Message.session_id == ChatSession.id)
        .join(User, ChatSession.user_id == User.id)
        .where(
            Message.role == "assistant",
            Message.status == "completed",
            Message.deleted_at.is_(None),
            ChatSession.status != "deleted",
            Message.created_at >= since,
        )
        .order_by(Message.created_at, Message.sequence_no)
    )
    if consent_version is not None:
        answered = answered.join(PrivacyConsent, _consented(consent_version))

    turns: list[Turn] = []
    for answer, owner in (await session.execute(answered)).all():
        if not is_executive(owner.role):
            continue
        question = await _question(session, answer)
        if question is None or not question.content.strip():
            continue
        kind: SourceKind = "no_evidence" if answer.meta.get("offer") else "staff_chat"
        turns.append(Turn(kind, question.content, answer.content, answer.id, question.id))

    rated = (
        select(Feedback, Message)
        .join(Message, Feedback.message_id == Message.id)
        .join(ChatSession, Message.session_id == ChatSession.id)
        .where(
            Feedback.rating == -1,
            Feedback.comment.is_not(None),
            Feedback.created_at >= since,
            Message.deleted_at.is_(None),
            ChatSession.status != "deleted",
        )
        .order_by(Feedback.created_at)
    )
    if consent_version is not None:
        rated = rated.join(PrivacyConsent, _consented(consent_version))
    for feedback, answer in (await session.execute(rated)).all():
        comment = (feedback.comment or "").strip()
        question = await _question(session, answer)
        if not comment or question is None:
            continue
        turns.append(
            Turn("feedback", question.content, answer.content, answer.id, question.id, comment)
        )
    return turns
