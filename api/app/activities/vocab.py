"""Fixed word lists and the semester rule for the activity log (ADR-039).

활동 기록의 고정 단어 목록과 학기 규칙 (ADR-039).
"""

from __future__ import annotations

from datetime import date
from typing import Final, Literal, get_args

# Activity kinds: the regular activities in 학기별_활동_흐름.md plus ones the club records.
# 활동 종류: 학기별_활동_흐름.md의 정규 활동과 동아리가 기록해 온 활동.
ActivityKind = Literal[
    "카페탐방",
    "커피 세미나",
    "티 세미나",
    "티클래스",
    "티파티",
    "다회",
    "MT",
    "총회",
    "홍보부스",
    "홈커밍데이",
    "동방투어",
    "기타",
]
ACTIVITY_KINDS: Final[tuple[str, ...]] = get_args(ActivityKind)

# Tea family of a served tea; the web colours each cup by it.
# 나온 차의 계열. 웹이 이것으로 찻잔 색을 정한다.
TeaFamily = Literal["녹차", "백차", "황차", "우롱", "홍차", "보이차", "허브", "커피", "기타"]
TEA_FAMILIES: Final[tuple[str, ...]] = get_args(TeaFamily)

# Taste words instead of star ratings (운하 2026-12-15). Changing the list is a one-line edit.
# 별점 대신 맛·향 단어 (운하 2026-12-15). 목록을 바꾸려면 한 줄만 고친다.
Taste = Literal[
    "꽃향",
    "과일향",
    "꿀향",
    "풀향",
    "볶은향",
    "나무향",
    "흙향",
    "단맛",
    "감칠맛",
    "산미",
    "쓴맛",
    "떫은맛",
    "가벼움",
    "부드러움",
    "묵직함",
]
TASTES: Final[tuple[str, ...]] = get_args(Taste)

MAX_TEAS: Final = 12
MAX_TASTES: Final = 8


def semester_of(day: date) -> str:
    """Return the club semester for a date: Mar–Aug = -1, Sep–Feb = -2 (Jan–Feb = last year's -2).

    날짜의 학기를 돌려준다: 3–8월은 1학기, 9–2월은 2학기 (1–2월은 전 해 2학기).
    """
    if day.month >= 9:
        return f"{day.year}-2"
    if day.month >= 3:
        return f"{day.year}-1"
    return f"{day.year - 1}-2"


def semester_range(semester: str) -> tuple[date, date]:
    """Return the first and last day of a "YYYY-1"/"YYYY-2" semester (inclusive).

    "YYYY-1"/"YYYY-2" 학기의 첫날과 마지막 날(포함)을 돌려준다.
    """
    year_text, half = semester.split("-")
    year = int(year_text)
    if half == "1":
        return date(year, 3, 1), date(year, 8, 31)
    if half == "2":
        end_year = year + 1
        leap = end_year % 4 == 0 and (end_year % 100 != 0 or end_year % 400 == 0)
        return date(year, 9, 1), date(end_year, 2, 29 if leap else 28)
    raise ValueError(f"bad semester: {semester}")
