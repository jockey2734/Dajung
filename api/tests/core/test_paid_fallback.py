"""Paid fallback decision, failure messages and the recent-answer loader (ADR-033).

유료 대체 판정, 실패 문구, 최근 답변 로더 (ADR-033).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from api.app.core.config import settings
from api.app.core.paid_fallback import (
    GENERIC_FAILURE,
    LOCAL_FAILURE_PLAIN,
    PAID_FAILURE,
    Decision,
    RecentAnswer,
    decide,
    failure_message,
    load_recent,
)
from api.app.core.security import hash_password
from api.app.db.models import ChatSession, Message, User
from api.tests.conftest import ApiHarness

NOW = datetime(2026, 12, 8, 6, 0, tzinfo=UTC)


def _a(
    minutes_ago: int,
    status: str = "completed",
    code: str | None = None,
    backend: str | None = "local",
    paid_until: datetime | None = None,
) -> RecentAnswer:
    return RecentAnswer(
        created_at=NOW - timedelta(minutes=minutes_ago),
        status=status,
        error_code=code,
        backend=backend,
        paid_until=paid_until,
    )


def _failed(minutes_ago: int) -> RecentAnswer:
    """A local answer that failed with llm_down.

    llm_down으로 실패한 로컬 답.
    """
    return _a(minutes_ago, status="failed", code="llm_down")


@pytest.fixture(autouse=True)
def _local_with_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "local")
    monkeypatch.setattr(settings, "anthropic_api_key", "set-in-env")
    monkeypatch.setattr(settings, "paid_fallback_failures", 2)
    monkeypatch.setattr(settings, "paid_fallback_minutes", 30)


def test_no_failures_stays_local() -> None:
    assert decide([], NOW, "staff") == Decision(backend="local", eligible=True)


def test_one_failure_stays_local_and_is_counted() -> None:
    assert decide([_failed(1)], NOW, "staff") == Decision(
        backend="local", failures=1, eligible=True
    )


@pytest.mark.parametrize("role", ["owner", "president", "staff"])
def test_two_failures_open_a_paid_window(role: str) -> None:
    out = decide([_failed(1), _failed(2)], NOW, role)
    assert out == Decision(
        backend="anthropic",
        paid_until=NOW + timedelta(minutes=30),
        failures=2,
        eligible=True,
        started=True,
    )


def test_a_completed_answer_breaks_the_run() -> None:
    out = decide([_failed(1), _a(2), _failed(3)], NOW, "staff")
    assert (out.backend, out.failures) == ("local", 1)


def test_failures_outside_the_window_are_ignored() -> None:
    out = decide([_failed(1), _failed(31)], NOW, "staff")
    assert (out.backend, out.failures) == ("local", 1)


@pytest.mark.parametrize(
    "other",
    [
        _a(2, status="failed", code="qdrant_down"),
        _a(2, status="failed", code="interrupted"),
        _a(2, status="failed", code="llm_down", backend="anthropic"),
        _a(2, status="failed", code="llm_down", backend=None),
    ],
)
def test_only_local_model_failures_count(other: RecentAnswer) -> None:
    out = decide([_failed(1), other], NOW, "staff")
    assert (out.backend, out.failures) == ("local", 1)


def test_an_open_window_keeps_its_end() -> None:
    until = NOW + timedelta(minutes=10)
    out = decide([_a(5, backend="anthropic", paid_until=until)], NOW, "staff")
    assert out == Decision(backend="anthropic", paid_until=until, eligible=True)


def test_a_newer_row_does_not_hide_an_open_window() -> None:
    until = NOW + timedelta(minutes=10)
    recent = [
        _a(1, status="failed", code="interrupted", backend=None),
        _a(5, backend="anthropic", paid_until=until),
    ]
    assert decide(recent, NOW, "staff").paid_until == until


def test_an_expired_window_goes_back_to_local() -> None:
    expired = NOW - timedelta(minutes=1)
    out = decide([_a(25, backend="anthropic", paid_until=expired)], NOW, "staff")
    assert out == Decision(backend="local", eligible=True)


def test_other_roles_never_get_the_paid_model() -> None:
    # "member" is the planned normal-member role (운하 2026-12-08).
    # "member"는 앞으로 생길 일반 부원 역할 (운하 2026-12-08).
    out = decide([_failed(1), _failed(2)], NOW, "member")
    assert out == Decision(backend="local", failures=2)


def test_no_anthropic_key_means_no_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    out = decide([_failed(1), _failed(2)], NOW, "staff")
    assert out == Decision(backend="local", failures=2)


def test_the_anthropic_backend_needs_no_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "answer_backend", "anthropic")
    out = decide([_failed(1), _failed(2)], NOW, "staff")
    assert out == Decision(backend="anthropic")


def test_meta_names_the_backend_and_the_window_end() -> None:
    assert Decision(backend="local").meta() == {"backend": "local"}
    paid = Decision(backend="anthropic", paid_until=NOW, eligible=True)
    assert paid.meta() == {"backend": "anthropic", "paid_until": "2026-12-08T06:00:00+00:00"}


def test_first_local_failure_warns_about_the_paid_model() -> None:
    message = failure_message(Decision(backend="local", failures=0, eligible=True))
    assert message == (
        "로컬 모델이 답하지 못했어요. 다시 시도해 주세요. 한 번 더 실패하면 그다음 질문은 "
        "유료 모델(Claude)이 답하고 30분 동안 유지돼요."
    )


def test_second_local_failure_says_the_next_try_is_paid() -> None:
    message = failure_message(Decision(backend="local", failures=1, eligible=True))
    assert message == (
        "로컬 모델이 두 번 연속 답하지 못했어요. 다시 시도하면 유료 모델(Claude)이 답해요. "
        "질문과 관련 동아리 자료가 Anthropic으로 전송되고, 30분 동안 유료 모델을 써요."
    )


def test_paid_turn_failure() -> None:
    decision = Decision(backend="anthropic", paid_until=NOW, eligible=True)
    assert failure_message(decision) == PAID_FAILURE


def test_ineligible_local_failure_does_not_mention_the_paid_model() -> None:
    assert failure_message(Decision(backend="local", failures=1)) == LOCAL_FAILURE_PLAIN


def test_anthropic_backend_failure_keeps_the_generic_message() -> None:
    assert failure_message(Decision(backend="anthropic")) == GENERIC_FAILURE


async def _seed(api_harness: ApiHarness) -> uuid.UUID:
    """Two users; the first has answers inside and outside the window.

    사용자 둘. 첫 사용자는 창 안팎의 답을 갖는다.
    """
    _, factory, _ = api_harness
    async with factory() as session:
        me = User(
            email="me@test.local",
            password_hash=hash_password("pw12345678"),
            name="나",
            role="staff",
            status="active",
            profile={},
        )
        other = User(
            email="other@test.local",
            password_hash=hash_password("pw12345678"),
            name="남",
            role="staff",
            status="active",
            profile={},
        )
        session.add_all([me, other])
        await session.flush()
        mine = ChatSession(user_id=me.id, title="내 대화", status="active", meta={})
        theirs = ChatSession(user_id=other.id, title="남 대화", status="active", meta={})
        session.add_all([mine, theirs])
        await session.flush()
        paid = {"backend": "anthropic", "paid_until": "2026-12-08T06:20:00+00:00"}
        rows: list[tuple[ChatSession, str, int, str, str | None, dict[str, str], int]] = [
            (mine, "user", 1, "completed", None, {}, 3),
            (mine, "assistant", 2, "failed", "llm_down", {"backend": "local"}, 3),
            (mine, "assistant", 4, "completed", None, paid, 1),
            (mine, "assistant", 6, "completed", None, {"backend": "local"}, 45),
            (theirs, "assistant", 2, "failed", "llm_down", {"backend": "local"}, 1),
        ]
        for chat, role, seq, status, code, meta, minutes_ago in rows:
            session.add(
                Message(
                    session_id=chat.id,
                    user_id=me.id if role == "user" else None,
                    role=role,
                    content="",
                    sequence_no=seq,
                    status=status,
                    error_code=code,
                    meta=meta,
                    created_at=NOW - timedelta(minutes=minutes_ago),
                )
            )
        await session.commit()
        return me.id


async def test_load_recent_reads_my_answers_in_the_window_newest_first(
    api_harness: ApiHarness,
) -> None:
    me = await _seed(api_harness)
    _, factory, _ = api_harness
    async with factory() as session:
        recent = await load_recent(session, me, NOW)
    assert recent == [
        RecentAnswer(
            created_at=NOW - timedelta(minutes=1),
            status="completed",
            error_code=None,
            backend="anthropic",
            paid_until=datetime(2026, 12, 8, 6, 20, tzinfo=UTC),
        ),
        RecentAnswer(
            created_at=NOW - timedelta(minutes=3),
            status="failed",
            error_code="llm_down",
            backend="local",
            paid_until=None,
        ),
    ]
