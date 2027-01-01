"""The running minutes draft: one at a time, outliving the request that asked (ADR-048).

돌고 있는 회의록 초안: 한 번에 하나, 부탁한 요청보다 오래 산다 (ADR-048).

State lives in this process. A restart loses a running draft; the memo and the minutes
are untouched and the button can be pressed again.
상태는 이 프로세스에만 있다. 다시 시작하면 쓰던 초안은 사라진다. 메모와 회의록은 그대로이고
버튼을 다시 누르면 된다.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable

from api.app.core.errors import ApiError
from api.app.core.logging import get_logger
from api.app.schemas.minutes import MinutesDraftOut

log = get_logger(__name__)

FAILED_MESSAGE = "초안을 쓰지 못했습니다. 잠시 뒤에 다시 눌러 주세요. 적은 내용은 그대로 있습니다."

_state: dict[uuid.UUID, MinutesDraftOut] = {}
_task: asyncio.Task[None] | None = None


def busy() -> bool:
    return _task is not None and not _task.done()


def state_of(minutes_id: uuid.UUID) -> MinutesDraftOut:
    return _state.get(minutes_id, MinutesDraftOut(status="idle"))


async def _run(minutes_id: uuid.UUID, work: Callable[[], Awaitable[None]]) -> None:
    try:
        await work()
    except ApiError as exc:
        _state[minutes_id] = MinutesDraftOut(status="failed", message=exc.message)
    except Exception as exc:  # noqa: BLE001 — background work must not crash
        # Only the type: an error text can quote the memo.
        # 종류만 남긴다: 오류 글이 메모를 인용할 수 있다.
        log.error("minutes draft failed", minutes_id=str(minutes_id), error=type(exc).__name__)
        _state[minutes_id] = MinutesDraftOut(status="failed", message=FAILED_MESSAGE)
    else:
        _state[minutes_id] = MinutesDraftOut(status="done")
        log.info("minutes draft done", minutes_id=str(minutes_id))


def start(minutes_id: uuid.UUID, work: Callable[[], Awaitable[None]]) -> MinutesDraftOut:
    """Start the draft. The caller has checked busy() with no await in between.

    초안을 시작한다. 부르는 쪽이 사이에 await 없이 busy()를 확인했다.
    """
    global _task
    _state[minutes_id] = MinutesDraftOut(status="running")
    _task = asyncio.create_task(_run(minutes_id, work))
    return _state[minutes_id]


async def wait_for_draft() -> None:
    if _task is not None:
        await asyncio.gather(_task, return_exceptions=True)


async def cancel_draft() -> None:
    """Stop the running draft (shutdown).

    돌고 있는 초안을 멈춘다(종료 시).
    """
    global _task
    if _task is not None:
        _task.cancel()
        await wait_for_draft()
    _task = None
    _state.clear()
