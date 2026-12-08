"""Per-turn token tally: every model call adds its token counts to the running turn.

턴별 토큰 합계: 모든 모델 호출이 진행 중인 턴에 토큰 수를 더한다.

`complete()` returns only text, so the counts travel through a context variable
instead of every caller. A chat turn starts a tally; the Ollama and Anthropic
clients record into it. Worker threads (`asyncio.to_thread`, LangGraph's sync
nodes) copy the context, and the tally is one shared object, so their calls
count too. Outside a turn (ingest headers, OCR) recording does nothing.

`complete()`는 글자만 돌려주므로 토큰 수는 호출부마다 넘기지 않고 컨텍스트 변수로
옮긴다. 채팅 턴이 합계를 시작하고, Ollama·Anthropic 클라이언트가 거기에 기록한다.
작업 스레드(`asyncio.to_thread`, LangGraph 동기 노드)는 컨텍스트를 복사하고 합계는
하나의 공유 객체라 그 호출도 센다. 턴 밖(ingest 헤더·OCR)에서는 기록이 아무 일도
하지 않는다.
"""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class TokenTally:
    input_tokens: int = 0
    output_tokens: int = 0

    @property
    def total_tokens(self) -> int:
        return self.input_tokens + self.output_tokens


_current: ContextVar[TokenTally | None] = ContextVar("token_tally", default=None)


def start_tally() -> TokenTally:
    """Begin counting for the current turn and return the shared tally.

    지금 턴의 집계를 시작하고 공유 합계를 돌려준다.
    """
    tally = TokenTally()
    _current.set(tally)
    return tally


def record(input_tokens: int | None, output_tokens: int | None) -> None:
    """Add one call's counts to the running turn, if there is one.

    진행 중인 턴이 있으면 호출 한 번의 토큰 수를 더한다.
    """
    tally = _current.get()
    if tally is None:
        return
    tally.input_tokens += input_tokens or 0
    tally.output_tokens += output_tokens or 0
