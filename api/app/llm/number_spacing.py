"""Attach a number to the Korean unit right after it in local answers (2026-12-20).

로컬 답에서 숫자와 바로 뒤 한국어 단위 사이의 공백을 붙인다 (2026-12-20).

qwen3.5:9b writes "2026 년 1 월" and "8 월 4 일". Only a unit from the fixed list is
attached, and only when what follows the unit is an ending/boundary or a listed
particle: "3 일반" and "2 명예" are different words and stay spaced. Code fences,
inline code, and citation markers such as [7] are left untouched.
qwen3.5:9b는 "2026 년 1 월", "8 월 4 일"처럼 쓴다. 정해진 목록의 단위만 붙이고,
단위 뒤가 끝·문장부호이거나 목록의 조사일 때만 붙인다: "3 일반", "2 명예"는 다른
낱말이라 그대로 둔다. 코드 블록, 인라인 코드, [7] 같은 인용 표시는 건드리지 않는다.
"""

from __future__ import annotations

import re

# Units the owner listed (운하 2026-12-20).
# 운하가 정한 단위 목록 (2026-12-20).
_UNITS = "년|월|일|학기|명|원|회|차|시|분|개"
_PATTERN = re.compile(rf"(?<![\d,])(\d[\d,]*)([ \t]+)({_UNITS})")
# Endings that may follow a unit without making it another word.
# 단위 뒤에 붙어도 다른 낱말이 되지 않는 조사·접미사.
_PARTICLES = (
    "에서",
    "에게",
    "부터",
    "까지",
    "으로",
    "마다",
    "짜리",
    "에",
    "는",
    "은",
    "이",
    "가",
    "도",
    "만",
    "의",
    "로",
    "쯤",
    "전",
    "후",
    "안",
    "밖",
    "씩",
    "당",
    "경",
    "령",
    "째",
    # Copula and common endings after a unit: "1,000원입니다", "2명이에요".
    # 단위 뒤에 붙는 서술격 조사·어미: "1,000원입니다", "2명이에요".
    "입니다",
    "이에요",
    "예요",
    "이다",
    "이고",
    "이며",
    "이지만",
    "이라",
    "이란",
    "이야",
    "이지",
    "인가",
    "인지",
    "이었",
    "였",
    "이든",
    "이네",
    "이군",
    "인데",
    "이면",
    "이면서",
    "이라서",
    "이라도",
)
# Fenced or inline code: copied through unchanged.
# 펜스·인라인 코드: 그대로 둔다.
_CODE = re.compile(r"(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)")


def _is_hangul(char: str) -> bool:
    return "\uac00" <= char <= "\ud7a3"


def _attach_in_text(text: str) -> str:
    def replace(match: re.Match[str]) -> str:
        after = match.string[match.end() :]
        if after and _is_hangul(after[0]) and not after.startswith(_PARTICLES):
            return match.group(0)
        return f"{match.group(1)}{match.group(3)}"

    return _PATTERN.sub(replace, text)


def fix_number_spacing(text: str) -> str:
    """Attach spaced number-unit pairs outside code spans; leave everything else as is.

    코드 밖의 숫자-단위 띄어쓰기만 붙이고 나머지는 그대로 둔다.
    """
    parts = _CODE.split(text)
    return "".join(part if index % 2 else _attach_in_text(part) for index, part in enumerate(parts))
