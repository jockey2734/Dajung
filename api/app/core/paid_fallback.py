"""Paid-model fallback when the local answer model keeps failing (ADR-033).

로컬 답변 모델이 계속 실패할 때의 유료 모델 대체 (ADR-033).
On the local backend, a 집행부 account whose last answers failed twice in a row gets
its next question answered by Claude and keeps Claude for a fixed 30-minute window.
Nothing new is stored: the state is read back from each answer row's meta
(`backend`, `paid_until`), so it survives api restarts.
로컬 백엔드에서 집행부 계정의 최근 답이 연속 두 번 실패하면 다음 질문은 Claude가 답하고,
고정된 30분 동안 Claude를 쓴다. 새로 저장하는 것은 없다: 상태는 각 답변 행 meta
(`backend`, `paid_until`)에서 다시 읽으므로 api가 재시작해도 남는다.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from api.app.core.config import AnswerBackend, settings

# 집행부 roles; normal members (planned) never get the paid model (운하 2026-12-08).
# 집행부 역할. 앞으로 생길 일반 부원은 유료 모델을 쓰지 않는다 (운하 2026-12-08).
ELIGIBLE_ROLES = frozenset({"owner", "president", "staff"})
# run_turn's code for an answer that failed for any reason other than search.
# run_turn이 검색 장애가 아닌 답변 실패에 붙이는 코드.
LLM_DOWN = "llm_down"

GENERIC_FAILURE = "응답 생성 중 오류가 발생했습니다."
LOCAL_FAILURE_PLAIN = "로컬 모델이 답하지 못했어요. 잠시 뒤 다시 시도해 주세요."
PAID_FAILURE = "유료 모델도 답하지 못했어요. 잠시 뒤 다시 시도해 주세요."
_KOREAN_COUNT = {1: "한", 2: "두", 3: "세", 4: "네"}


@dataclass(frozen=True)
class RecentAnswer:
    """One of the user's recent answer rows, as the decision reads it.

    판정이 읽는 사용자의 최근 답변 행 하나.
    """

    created_at: datetime
    status: str
    error_code: str | None
    backend: str | None
    paid_until: datetime | None


@dataclass(frozen=True)
class Decision:
    """Which backend writes this turn's answer, and why.

    이번 턴의 답을 어느 백엔드가 쓰는지, 그리고 그 이유.
    """

    backend: AnswerBackend
    # End of the paid window on a paid fallback turn; None otherwise.
    # 유료 대체 턴이면 유료 창이 끝나는 시각, 아니면 None.
    paid_until: datetime | None = None
    # Local answer failures in a row just before this turn.
    # 이번 턴 직전까지 연속된 로컬 답변 실패 수.
    failures: int = 0
    # Whether this account can get the paid fallback at all.
    # 이 계정이 유료 대체를 받을 수 있는지.
    eligible: bool = False
    # True on the turn that opens a new paid window.
    # 새 유료 창을 여는 턴이면 True.
    started: bool = False

    def meta(self) -> dict[str, str]:
        """Keys this turn adds to its answer row's meta.

        이번 턴이 답변 행 meta에 더하는 키.
        """
        out = {"backend": str(self.backend)}
        if self.paid_until is not None:
            out["paid_until"] = self.paid_until.isoformat()
        return out


def global_decision() -> Decision:
    """The configured backend with no fallback — CLI turns and the anthropic backend.

    대체 없이 설정된 백엔드 — CLI 턴과 anthropic 백엔드.
    """
    return Decision(backend=settings.answer_backend)


def _is_local_failure(answer: RecentAnswer) -> bool:
    return answer.status == "failed" and answer.error_code == LLM_DOWN and answer.backend == "local"


def decide(recent: list[RecentAnswer], now: datetime, role: str) -> Decision:
    """Pick this turn's backend from the user's recent answers, newest first.

    사용자의 최근 답변(최신순)으로 이번 턴의 백엔드를 고른다.
    """
    if settings.answer_backend != "local":
        return global_decision()
    window = timedelta(minutes=settings.paid_fallback_minutes)
    in_window = [answer for answer in recent if answer.created_at >= now - window]
    failures = 0
    for answer in in_window:
        if not _is_local_failure(answer):
            break
        failures += 1
    if role not in ELIGIBLE_ROLES or not settings.anthropic_api_key:
        return Decision(backend="local", failures=failures)
    # Any row may carry the window — a newer interrupted row must not hide it.
    # 어느 행이든 창을 갖고 있을 수 있다 — 더 최근의 중단된 행이 가리면 안 된다.
    open_until = [
        answer.paid_until
        for answer in in_window
        if answer.paid_until is not None and answer.paid_until > now
    ]
    if open_until:
        return Decision(
            backend="anthropic", paid_until=max(open_until), failures=failures, eligible=True
        )
    if failures >= settings.paid_fallback_failures:
        return Decision(
            backend="anthropic",
            paid_until=now + window,
            failures=failures,
            eligible=True,
            started=True,
        )
    return Decision(backend="local", failures=failures, eligible=True)


def failure_message(decision: Decision) -> str:
    """What the user reads when this turn's answer failed with LLM_DOWN.

    이번 턴의 답이 LLM_DOWN으로 실패했을 때 사용자가 읽는 문구.
    The second warning doubles as consent: retrying sends the question and the
    matching club documents to Anthropic.
    두 번째 경고는 동의 안내를 겸한다: 다시 시도하면 질문과 관련 동아리 자료가
    Anthropic으로 간다.
    """
    if decision.backend == "anthropic":
        return PAID_FAILURE if decision.paid_until is not None else GENERIC_FAILURE
    if not decision.eligible:
        return LOCAL_FAILURE_PLAIN
    failures = decision.failures + 1
    minutes = settings.paid_fallback_minutes
    left = settings.paid_fallback_failures - failures
    if left > 0:
        more = _KOREAN_COUNT.get(left, str(left))
        return (
            f"로컬 모델이 답하지 못했어요. 다시 시도해 주세요. {more} 번 더 실패하면 "
            f"그다음 질문은 유료 모델(Claude)이 답하고 {minutes}분 동안 유지돼요."
        )
    count = _KOREAN_COUNT.get(failures, str(failures))
    return (
        f"로컬 모델이 {count} 번 연속 답하지 못했어요. 다시 시도하면 유료 모델(Claude)이 "
        f"답해요. 질문과 관련 동아리 자료가 Anthropic으로 전송되고, {minutes}분 동안 "
        "유료 모델을 써요."
    )
