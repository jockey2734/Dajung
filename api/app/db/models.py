"""ORM models — users and invitation codes.

ORM 모델 — 사용자와 통과번호.

Schema source of truth: webapp-plan.md §5.
스키마 단일 기준: webapp-plan.md §5.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from api.app.activities.vocab import ACTIVITY_KINDS, TEA_FAMILIES
from api.app.db.base import Base

# Portable JSON: JSONB on Postgres, plain JSON elsewhere (SQLite in tests).
# 이식 가능한 JSON: Postgres에선 JSONB, 그 외(테스트 SQLite)는 일반 JSON.
PortableJSON = JSON().with_variant(JSONB(), "postgresql")


class User(Base):
    """Club account — ``role`` drives authz, ``title`` is display-only.

    동아리 계정 — ``role``이 권한을 결정하고 ``title``은 표시 전용이다.
    """

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'president', 'staff', 'member')", name="ck_users_role"),
        CheckConstraint("status IN ('active', 'suspended', 'deleted')", name="ck_users_status"),
        CheckConstraint(
            "daily_limit_override IS NULL OR daily_limit_override BETWEEN 1 AND 999",
            name="ck_users_daily_limit_override",
        ),
        Index(
            "uq_users_single_president",
            "role",
            unique=True,
            postgresql_where=text("role = 'president'"),
            sqlite_where=text("role = 'president'"),
        ),
    )

    # Client-side uuid4 — works on SQLite too; migration adds gen_random_uuid() as belt.
    # 클라이언트 측 uuid4 — SQLite에서도 동작. 마이그레이션이 gen_random_uuid()를 보강한다.
    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(100))
    # Shown in place of the real name when set; the user edits it, the real name stays.
    # 있으면 실명 대신 보인다. 사용자가 고치고, 실명은 그대로 둔다.
    nickname: Mapped[str | None] = mapped_column(String(30))
    # Off: answers skip the memory; the weekly job still updates it (owner, 2026-12-06).
    # 끄면 답변에 메모리를 안 쓴다. 주간 잡은 계속 갱신한다 (운하, 2026-12-06).
    memory_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Members may edit the pantry only when owner or president turns this on (ADR-034).
    # 일반 부원은 owner·회장이 켜 준 경우에만 재고를 편집한다 (ADR-034).
    can_edit_pantry: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    role: Mapped[str] = mapped_column(String(10), default="staff")
    # Job title (회장, 총무부장, …) — rotates every semester, never checked by code.
    # 직책(회장, 총무부장 등) — 학기마다 바뀌며 코드가 검사하지 않는다.
    title: Mapped[str | None] = mapped_column(String(50))
    status: Mapped[str] = mapped_column(String(10), default="active")
    profile: Mapped[dict[str, Any]] = mapped_column(PortableJSON, default=dict)
    # Only staff (집행부) terms end — then the account becomes a member (ADR-034).
    # NULL for owner, president and members (2026-12-10).
    # 집행부(staff) 임기만 끝나고, 끝나면 일반 부원이 된다 (ADR-034).
    # owner·회장·일반 부원은 NULL (2026-12-10).
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The invitation code this account signed up with (ADR-034); NULL before 2026-12-08.
    # use_alter: invitation_codes.used_by points back at users, so the two tables form a cycle.
    # 이 계정이 가입에 쓴 통과번호 (ADR-034). 2026-12-08 이전 가입은 NULL.
    # use_alter: invitation_codes.used_by가 users를 가리켜 두 테이블이 순환한다.
    invitation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("invitation_codes.id", name="fk_users_invitation_id", use_alter=True)
    )
    # Admin quota controls (2026-12-08): no-limit switch, own daily number (NULL = role
    # default), and the moment today's count was last reset for this account.
    # 관리자 한도 조절 (2026-12-08): 무제한 스위치, 개인 하루 한도(NULL = 역할 기본),
    # 이 계정의 오늘 횟수를 마지막으로 되돌린 시각.
    quota_unlimited: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    daily_limit_override: Mapped[int | None] = mapped_column(Integer)
    quota_reset_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    must_change_password: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class PresidentTransfer(Base):
    """Permanent audit record for president appointments and transfers.

    회장 최초 임명·권한 이양을 영구 보존하는 감사 기록.
    """

    __tablename__ = "president_transfers"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    from_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    to_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RoleChange(Base):
    """Audit row for a role change outside president handover (ADR-034).

    회장 인계 밖의 역할 변경 감사 행 (ADR-034).
    """

    __tablename__ = "role_changes"
    __table_args__ = (
        CheckConstraint(
            "reason IN ('term_expired', 'promoted', 'demoted')", name="ck_role_changes_reason"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    from_role: Mapped[str] = mapped_column(String(10))
    to_role: Mapped[str] = mapped_column(String(10))
    # NULL = the system itself (a staff term ran out).
    # NULL = 시스템 자신 (집행부 임기 만료).
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class QuotaSettings(Base):
    """The one row of club-wide quota switches (admin quota controls, 2026-12-08).

    동아리 전체 한도 스위치 한 행 (관리자 한도 조절, 2026-12-08).
    """

    __tablename__ = "quota_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_quota_settings_single_row"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    # Off = nobody has a daily limit (e.g. during a club event).
    # 끄면 아무도 하루 한도가 없다 (예: 동아리 행사 중).
    limits_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # "Reset everyone today": questions before this moment no longer count.
    # "모두 초기화": 이 시각 이전 질문은 더 이상 세지 않는다.
    reset_all_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class InfoVersion(Base):
    """One saved version of the current-info page; the newest is current (ADR-035).

    현재 정보 페이지의 저장된 판 하나. 가장 최근 판이 현재 판이다 (ADR-035).
    """

    __tablename__ = "info_versions"
    __table_args__ = (
        UniqueConstraint("seq", name="uq_info_versions_seq"),
        CheckConstraint(
            "index_status IN ('pending', 'done', 'failed')", name="ck_info_versions_index_status"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    # 1, 2, 3, …: two saves from the same base collide here, so neither overwrites silently.
    # 1, 2, 3, …: 같은 판에서 시작한 두 저장이 여기서 부딪혀 몰래 덮어쓰지 못한다.
    seq: Mapped[int] = mapped_column(Integer)
    # [{title, body, changed_on}] — changed_on is the KST date that section last changed.
    # [{title, body, changed_on}] — changed_on은 그 섹션이 마지막으로 바뀐 KST 날짜.
    sections: Mapped[list[dict[str, Any]]] = mapped_column(PortableJSON, default=list)
    # Editor names stay here and never reach the generated file.
    # 편집자 이름은 여기만 있고 생성 파일에는 들어가지 않는다.
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    restored_from: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("info_versions.id"))
    index_status: Mapped[str] = mapped_column(
        String(10), default="pending", server_default="pending"
    )
    indexed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StaffSemester(Base):
    """Named executive roster row for one academic semester.

    한 학기 집행부 명단의 이름 기반 행.
    """

    __tablename__ = "staff_semesters"
    __table_args__ = (
        UniqueConstraint("semester", "member_name", name="uq_staff_semesters_semester_member"),
        CheckConstraint(
            "semester ~ '^[0-9]{4}-[12]$'",
            name="ck_staff_semesters_semester_postgresql",
        ).ddl_if(dialect="postgresql"),
        CheckConstraint(
            "length(semester) = 6 AND semester GLOB '[0-9][0-9][0-9][0-9]-[12]'",
            name="ck_staff_semesters_semester_sqlite",
        ).ddl_if(dialect="sqlite"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    semester: Mapped[str] = mapped_column(String(7))
    department: Mapped[str] = mapped_column(String(30))
    member_name: Mapped[str] = mapped_column(String(100))
    position: Mapped[str | None] = mapped_column(String(30))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ChatSession(Base):
    """One conversation thread — sidebar unit, LangGraph thread_id source.

    대화 스레드 1개 — 사이드바 단위이자 LangGraph thread_id의 원천.
    Schema: webapp-plan §5 (2026-07-07 확정).
    """

    __tablename__ = "chat_sessions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'archived', 'deleted')", name="ck_chat_sessions_status"
        ),
        Index("ix_chat_sessions_user_recent", "user_id", "last_message_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(10), default="active")
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Counters updated in the same transaction as message inserts (no drift).
    # 카운터는 메시지 insert와 같은 트랜잭션에서 갱신한다 (드리프트 방지).
    message_count: Mapped[int] = mapped_column(Integer(), default=0)
    attachment_count: Mapped[int] = mapped_column(Integer(), default=0)
    meta: Mapped[dict[str, Any]] = mapped_column("metadata", PortableJSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class Message(Base):
    """One turn in a session. content is PII-masked at write time
    (SECURITY.md §8 — single storage, no separate chat_logs).

    세션의 턴 1개. content는 기록 시점에 PII 마스킹된다
    (SECURITY.md §8 — 단일 저장, 별도 chat_logs 없음).
    """

    __tablename__ = "messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant', 'system')", name="ck_messages_role"),
        CheckConstraint(
            "status IN ('completed', 'streaming', 'failed', 'deleted')",
            name="ck_messages_status",
        ),
        UniqueConstraint("session_id", "sequence_no", name="uq_messages_session_seq"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chat_sessions.id"), index=True)
    # NULL for assistant/system turns (webapp-plan §5).
    # assistant/system 턴은 NULL (webapp-plan §5).
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    role: Mapped[str] = mapped_column(String(10))
    content: Mapped[str] = mapped_column(Text)
    content_type: Mapped[str] = mapped_column(String(20), default="markdown")
    parent_message_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("messages.id"))
    sequence_no: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(10), default="completed")
    error_code: Mapped[str | None] = mapped_column(String(30))
    # route / citations / model_used live here (webapp-plan §5).
    # route / citations / model_used는 여기에 담는다 (webapp-plan §5).
    meta: Mapped[dict[str, Any]] = mapped_column("metadata", PortableJSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Attachment(Base):
    """Conversation-scoped uploaded file and parsed text cache.

    대화 첨부 파일과 파싱 텍스트 캐시.
    """

    __tablename__ = "attachments"
    __table_args__ = (
        CheckConstraint(
            "parse_status IN ('pending', 'parsed', 'failed')", name="ck_attachments_parse_status"
        ),
        Index("ix_attachments_user_id", "user_id"),
        Index("ix_attachments_sha256", "sha256"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    # Nullable until the user sends a chat turn with the attachment.
    # 첨부를 포함해 채팅을 보내기 전까지는 NULL일 수 있다.
    session_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("chat_sessions.id"))
    message_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("messages.id"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    original_filename: Mapped[str] = mapped_column(Text)
    mime_type: Mapped[str] = mapped_column(String(255))
    byte_size: Mapped[int] = mapped_column(Integer())
    sha256: Mapped[str] = mapped_column(String(64))
    storage_path: Mapped[str] = mapped_column(Text)
    parsed_text: Mapped[str] = mapped_column(Text, default="")
    parsed_chars: Mapped[int] = mapped_column(Integer(), default=0)
    parse_status: Mapped[str] = mapped_column(String(10), default="pending")
    parse_error: Mapped[str | None] = mapped_column(Text)
    promoted_doc_id: Mapped[uuid.UUID | None] = mapped_column(Uuid())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ModelRun(Base):
    """Metadata for one AI call, without raw prompts/responses (ADR-009).

    AI 호출 1회의 메타데이터. 원문 프롬프트/응답은 저장하지 않는다 (ADR-009).
    """

    __tablename__ = "model_runs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id"))
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chat_sessions.id"))
    model_provider: Mapped[str] = mapped_column(String(50))
    model_name: Mapped[str] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(100))
    input_tokens: Mapped[int] = mapped_column(Integer(), default=0)
    output_tokens: Mapped[int] = mapped_column(Integer(), default=0)
    total_tokens: Mapped[int] = mapped_column(Integer(), default=0)
    latency_ms: Mapped[int | None] = mapped_column(Integer())
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 6))
    finish_reason: Mapped[str | None] = mapped_column(String(50))
    params: Mapped[dict[str, Any]] = mapped_column(PortableJSON, default=dict)
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RetrievalEvent(Base):
    """Search telemetry for eval and citation-quality review.

    eval과 인용 품질 점검을 위한 검색 이벤트 기록.
    """

    __tablename__ = "retrieval_events"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id"))
    model_run_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("model_runs.id"))
    query_text: Mapped[str] = mapped_column(Text)
    filters: Mapped[dict[str, Any]] = mapped_column(PortableJSON, default=dict)
    top_k: Mapped[int] = mapped_column(Integer())
    chunks: Mapped[list[dict[str, Any]]] = mapped_column(PortableJSON, default=list)
    latency_ms: Mapped[int | None] = mapped_column(Integer())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Feedback(Base):
    """Thumbs up/down feedback for an assistant message.

    assistant 메시지에 대한 좋아요/싫어요 피드백.
    """

    __tablename__ = "feedbacks"
    __table_args__ = (
        CheckConstraint("rating IN (-1, 1)", name="ck_feedbacks_rating"),
        UniqueConstraint("message_id", "user_id", name="uq_feedbacks_message_user"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    rating: Mapped[int] = mapped_column(SmallInteger())
    comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # When the operator marked this 👎 as dealt with, and who (2026-12-13, migration 0015).
    # A new rating or comment clears both, so changed feedback is looked at again.
    # 운영자가 이 👎를 처리했다고 표시한 때와 사람 (2026-12-13, 마이그레이션 0015).
    # 평가나 이유가 바뀌면 둘 다 비워 다시 보게 한다.
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", name="fk_feedbacks_resolved_by")
    )


class CitationFeedback(Base):
    """A user's “this citation is wrong” mark on one document citation of an answer.

    답의 문서 인용 하나에 대한 사용자의 "이 근거는 안 맞아요" 표시.
    """

    __tablename__ = "citation_feedbacks"
    __table_args__ = (
        CheckConstraint("marker > 0", name="ck_citation_feedbacks_marker"),
        UniqueConstraint(
            "message_id", "user_id", "marker", name="uq_citation_feedbacks_message_user_marker"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    marker: Mapped[int] = mapped_column(Integer())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PrivacyConsent(Base):
    """Privacy policy consent by user and version.

    사용자·버전별 개인정보 고지 동의 기록.
    """

    __tablename__ = "privacy_consents"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    version: Mapped[str] = mapped_column(String(50), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PantryItem(Base):
    """Tea/coffee pantry inventory row (S5 router consumes this table).

    차·커피 찻장 재고 행 (S5 라우터가 이 테이블을 사용한다).
    """

    __tablename__ = "pantry_items"
    __table_args__ = (
        CheckConstraint("kind IN ('tea', 'coffee', 'other')", name="ck_pantry_items_kind"),
        CheckConstraint(
            "remaining_pct IN (0, 25, 50, 75, 100)", name="ck_pantry_items_remaining_pct"
        ),
        CheckConstraint("quantity >= 0", name="ck_pantry_items_quantity"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(String(10))
    remaining_pct: Mapped[int] = mapped_column(Integer())
    capacity_g: Mapped[int | None] = mapped_column(Integer())
    # Packs or tins of this item; remaining_pct is the open one (운하, 2026-12-05).
    # 이 품목의 봉지·통 수. remaining_pct는 연 한 개의 잔량이다 (운하, 2026-12-05).
    quantity: Mapped[int] = mapped_column(Integer(), default=1, server_default="1")
    note: Mapped[str | None] = mapped_column(Text)
    # Chosen container skin (2026-12-15); null = the kind's default look.
    # 고른 용기 스킨 (2026-12-15). null = 종류별 기본 모양.
    skin: Mapped[str | None] = mapped_column(String(30))
    updated_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class PantryChange(Base):
    """One saved change to a 찻장 item: who, when, and each field's old and new value.

    찻장 품목에 저장된 변경 하나: 누가, 언제, 필드마다 옛 값과 새 값.

    item_id has no foreign key on purpose: rows outlive a deleted item and keep its name
    (운하 2026-12-18 — kept, not shown yet).
    item_id에는 일부러 외래 키가 없다: 품목을 지워도 행이 남아 이름을 지닌다
    (운하 2026-12-18 — 남기되 아직 보여 주지 않음).
    """

    __tablename__ = "pantry_changes"
    __table_args__ = (
        CheckConstraint(
            "action IN ('create', 'update', 'delete')", name="ck_pantry_changes_action"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(Uuid(), index=True)
    item_name: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(String(10))
    # {field: [old, new]}; old is null on create, new is null on delete.
    # {필드: [옛 값, 새 값]}. 만들 때 옛 값은 null, 지울 때 새 값은 null.
    changes: Mapped[dict[str, list[Any]]] = mapped_column(PortableJSON, default=dict)
    changed_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


def _sql_in(values: tuple[str, ...]) -> str:
    # Quote a fixed word list for a CHECK constraint (our own constants, never user input).
    # CHECK 제약용으로 고정 단어 목록을 따옴표로 감싼다 (사용자 입력이 아니라 우리 상수).
    return ", ".join(f"'{v}'" for v in values)


class Activity(Base):
    """One club activity on the 활동 기록 page (ADR-039). No people's names are stored.

    활동 기록 페이지의 동아리 활동 하나 (ADR-039). 사람 이름은 저장하지 않는다.
    """

    __tablename__ = "activities"
    __table_args__ = (
        CheckConstraint(f"kind IN ({_sql_in(ACTIVITY_KINDS)})", name="ck_activities_kind"),
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="ck_activities_dates"),
        CheckConstraint(
            "attendees IS NULL OR (attendees >= 0 AND attendees <= 300)",
            name="ck_activities_attendees",
        ),
        Index("ix_activities_start_date", "start_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    start_date: Mapped[date] = mapped_column(Date())
    # Only for activities over several days (동방투어 and the like).
    # 여러 날에 걸친 활동(동방투어 등)에만.
    end_date: Mapped[date | None] = mapped_column(Date())
    kind: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(Text)
    place: Mapped[str | None] = mapped_column(Text)
    attendees: Mapped[int | None] = mapped_column(Integer())
    note: Mapped[str | None] = mapped_column(Text)
    # Taste words from vocab.TASTES, checked in the schema (a JSON list).
    # vocab.TASTES의 맛·향 단어. 스키마에서 검사한다 (JSON 목록).
    tastes: Mapped[list[str]] = mapped_column(PortableJSON, default=list)
    # Kept for the record, never shown on the page (no names, ADR-039).
    # 기록용으로만 둔다. 화면에는 보이지 않는다 (이름 없음, ADR-039).
    updated_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class ActivityTea(Base):
    """A tea or coffee served at an activity, in serving order (ADR-039).

    활동에서 나온 차·커피 하나, 나온 순서대로 (ADR-039).
    The pantry link is read-only: stock never changes from here. The name is copied so the
    record survives when the pantry item is deleted.
    찻장 연결은 읽기 전용이라 여기서 재고가 바뀌지 않는다. 이름을 복사해 두어 찻장 품목이
    지워져도 기록이 남는다.
    """

    __tablename__ = "activity_teas"
    __table_args__ = (
        CheckConstraint(f"family IN ({_sql_in(TEA_FAMILIES)})", name="ck_activity_teas_family"),
    )

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(SmallInteger(), primary_key=True)
    pantry_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("pantry_items.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(Text)
    family: Mapped[str] = mapped_column(String(10))


class BackupRun(Base):
    """One run of scripts/backup.sh or `scripts/restore.sh check`, for the owner system tab.

    owner 시스템 탭용 scripts/backup.sh 또는 `scripts/restore.sh check` 1회 실행 기록.
    """

    __tablename__ = "backup_runs"
    __table_args__ = (
        CheckConstraint("kind IN ('backup', 'restore_check')", name="ck_backup_runs_kind"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    kind: Mapped[str] = mapped_column(String(20))
    ok: Mapped[bool] = mapped_column(Boolean())
    # Backup folder name, e.g. 2026-12-07_0200.
    # 백업 폴더 이름. 예: 2026-12-07_0200.
    backup_name: Mapped[str] = mapped_column(String(40))
    note: Mapped[str | None] = mapped_column(Text)
    finished_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class UserMemory(Base):
    """Current per-user memory summary.

    사용자별 현재 메모리 요약.
    """

    __tablename__ = "user_memory"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    content: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserMemoryHistory(Base):
    """One-generation history for overwritten user memory.

    덮어쓴 사용자 메모리의 1세대 이력.
    """

    __tablename__ = "user_memory_history"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    content: Mapped[str] = mapped_column(Text)
    replaced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class InvitationCode(Base):
    """Signup gate code for one role, reusable until it expires (SECURITY.md §3, ADR-034).

    한 역할의 가입 게이트 코드. 만료 전까지 여러 사람이 쓸 수 있다 (SECURITY.md §3, ADR-034).

    Stored as a SHA-256 hash — the plaintext is shown once at issue time
    and delivered via KakaoTalk/SMS only, never email.
    SHA-256 해시로 저장 — 평문은 발급 순간 한 번만 표시되며
    카카오톡·문자로만 전달한다 (이메일 금지).
    """

    __tablename__ = "invitation_codes"
    __table_args__ = (
        CheckConstraint("role IN ('staff', 'member')", name="ck_invitation_codes_role"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # Role a signup with this code gets: staff (집행부) or member (일반 부원).
    # 이 코드로 가입하면 받는 역할: staff(집행부) 또는 member(일반 부원).
    role: Mapped[str] = mapped_column(String(10), default="staff", server_default="staff")
    # Free-text memo: who this code is meant for.
    # 누구에게 줄 코드인지 적는 자유 메모.
    note: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Single-use codes from before ADR-034 only; new signups leave these empty.
    # ADR-034 이전 일회용 코드만 쓴다. 새 가입은 비워 둔다.
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    used_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


_KG_SOURCE_CHECK = "source IN ('seed', 'code', 'model')"
_KG_STATUS_CHECK = "status IN ('approved', 'suggested')"


class KgNode(Base):
    """Document-graph node: a document, a listed word, or a series (ADR-031).

    문서 그래프 노드: 문서, 목록 단어, 시리즈 (ADR-031).
    Holds real file names — the same data class as data/.
    실제 파일명을 담는다 — data/와 같은 등급.
    """

    __tablename__ = "kg_nodes"
    __table_args__ = (
        UniqueConstraint("kind", "key", name="uq_kg_nodes_kind_key"),
        CheckConstraint(
            "kind IN ('document', 'name', 'role', 'event', 'series', 'item', 'supplier')",
            name="ck_kg_nodes_kind",
        ),
        CheckConstraint(_KG_SOURCE_CHECK, name="ck_kg_nodes_source"),
        CheckConstraint(_KG_STATUS_CHECK, name="ck_kg_nodes_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    kind: Mapped[str] = mapped_column(String(20))
    key: Mapped[str] = mapped_column(String(512))
    label: Mapped[str] = mapped_column(String(512))
    attrs: Mapped[dict[str, Any]] = mapped_column(PortableJSON, default=dict)
    source: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(10), default="approved")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class KgEdge(Base):
    """Document-graph edge between two nodes (ADR-031).

    두 노드 사이의 문서 그래프 엣지 (ADR-031).
    """

    __tablename__ = "kg_edges"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('other_name', 'in_series', 'about', 'mentions')", name="ck_kg_edges_kind"
        ),
        CheckConstraint(_KG_SOURCE_CHECK, name="ck_kg_edges_source"),
        CheckConstraint(_KG_STATUS_CHECK, name="ck_kg_edges_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    src_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("kg_nodes.id"), index=True)
    dst_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("kg_nodes.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    attrs: Mapped[dict[str, Any]] = mapped_column(PortableJSON, default=dict)
    source: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(10), default="approved")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SharedFile(Base):
    """A server file that the owner or 회장 picked for 집행부 to download (ADR-042).

    owner나 회장이 집행부가 내려받도록 고른 서버 파일 (ADR-042).
    `path` is relative to data_dir, POSIX style, so it survives a moved data root.
    `path`는 data_dir 기준 POSIX 상대 경로라 data 루트가 옮겨져도 유지된다.
    """

    __tablename__ = "shared_files"
    __table_args__ = (UniqueConstraint("path", name="uq_shared_files_path"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    path: Mapped[str] = mapped_column(Text())
    note: Mapped[str | None] = mapped_column(String(200))
    added_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class FileDownload(Base):
    """One original-file download, kept so owner and 회장 can see who took what (ADR-042).

    원본 파일 내려받기 한 번. owner와 회장이 누가 무엇을 받았는지 본다 (ADR-042).
    `ref` is the document id or the shared-file id; `file_name` is kept because the
    file itself can later be removed from the share or the index.
    `ref`는 문서 id 또는 공유 파일 id. 파일이 나중에 공유나 색인에서 빠져도 알 수
    있게 `file_name`을 함께 남긴다.
    """

    __tablename__ = "file_downloads"
    __table_args__ = (
        CheckConstraint("kind IN ('document', 'shared')", name="ck_file_downloads_kind"),
        Index("ix_file_downloads_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(10))
    ref: Mapped[str] = mapped_column(String(128))
    file_name: Mapped[str] = mapped_column(Text())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class MeetingMinutes(Base):
    """One meeting's minutes: what the list and the permission check need (ADR-048).

    회의 한 건의 회의록: 목록과 권한 확인에 필요한 것만 (ADR-048).
    The agenda, attendee names, body, memo and history live in the archive folder
    (api/app/minutes/store.py); no name is stored here.
    안건·참석자 이름·본문·메모·수정 기록은 아카이브 폴더에 있다
    (api/app/minutes/store.py). 이름은 여기에 저장하지 않는다.
    `semester` is fixed when the row is made: it names the folder and decides whose
    roster reads the source.
    `semester`는 행을 만들 때 정해진다. 폴더 이름이자 원문을 볼 명단을 정한다.
    """

    __tablename__ = "meeting_minutes"
    __table_args__ = (
        CheckConstraint("kind IN ('regular', 'urgent', 'other')", name="ck_meeting_minutes_kind"),
        CheckConstraint("status IN ('draft', 'final')", name="ck_meeting_minutes_status"),
        Index("ix_meeting_minutes_meeting_date", "meeting_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(), primary_key=True, default=uuid.uuid4)
    meeting_date: Mapped[date] = mapped_column(Date())
    semester: Mapped[str] = mapped_column(String(7))
    kind: Mapped[str] = mapped_column(String(10))
    title: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(10), default="draft")
    attendee_count: Mapped[int] = mapped_column(Integer, default=0)
    todo_total: Mapped[int] = mapped_column(Integer, default=0)
    todo_done: Mapped[int] = mapped_column(Integer, default=0)
    version: Mapped[int] = mapped_column(Integer, default=1)
    # Set when confirmed; index_status is pending, done or failed from then on.
    # 확정할 때 정해진다. index_status는 그때부터 pending, done, failed 가운데 하나.
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    index_status: Mapped[str | None] = mapped_column(String(10))
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    updated_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
