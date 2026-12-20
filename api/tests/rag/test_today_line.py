"""Today date line in answer prompts (운하 2026-12-20).

답 프롬프트 끝의 오늘 날짜 줄 (운하 2026-12-20).
"""

from __future__ import annotations

from datetime import UTC, datetime

from api.app.core.clock import KST
from api.app.rag.answer import today_line


def test_today_line_uses_kst_date_and_semester() -> None:
    assert today_line(datetime(2026, 12, 20, 3, 0, tzinfo=UTC)) == (
        "오늘: 2026-12-20 (2026-2학기). '지금'·'현재'는 이 날짜 기준이다."
    )


def test_today_line_converts_to_kst_and_handles_semester_boundary() -> None:
    # 2026-12-19 16:30 UTC is 2026-12-20 01:30 KST.
    # 2026-12-19 16:30 UTC는 2026-12-20 01:30 KST다.
    assert today_line(datetime(2026, 12, 19, 16, 30, tzinfo=UTC)).startswith("오늘: 2026-12-20 ")
    assert "(2025-2학기)" in today_line(datetime(2026, 2, 15, 12, 0, tzinfo=KST))
    assert "(2026-1학기)" in today_line(datetime(2026, 3, 1, 0, 0, tzinfo=KST))
