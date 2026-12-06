"""Add the other way of writing an hour: "저녁 6시" also as "18시", "19시" as "7시".

시각의 다른 표기를 더한다: "저녁 6시"는 "18시"로도, "19시"는 "7시"로도.

Search matches words and the reranker reads them literally, so "저녁 6시 아니야?" never
reached the sources that say 18시 (live 2026-12-06). With the other spelling added to
search and rerank, an 18시 source ranked first for all five 6 pm questions. Morning
hours ("오전 9시") and 12시 stay as they are.
검색은 글자를 맞추고 리랭커도 글자 그대로 읽어서, "저녁 6시 아니야?"는 18시라고 적힌
자료에 닿지 못했다 (2026-12-06 실측). 다른 표기를 검색·리랭크에 더하자 6시 질문 5개
모두 18시 자료가 1위였다. 오전 시각("오전 9시")과 12시는 그대로 둔다.
"""

from __future__ import annotations

import re

_HOUR = re.compile(r"(?:(오전|아침|새벽|오후|저녁|밤)\s*)?(?<![\d.:\-])(\d{1,2})\s*시(?!간)")
_MORNING = {"오전", "아침", "새벽"}


def with_clock_words(text: str) -> str:
    """`text` plus a "관련 시간:" line with the other spelling of each hour, if any.

    `text`에 각 시각의 다른 표기를 담은 "관련 시간:" 줄을 붙인다. 없으면 그대로.
    """
    words: list[str] = []
    for match in _HOUR.finditer(text):
        prefix, hour = match.group(1), int(match.group(2))
        if prefix in _MORNING:
            continue
        if 1 <= hour <= 11:
            word = f"{hour + 12}시"
        elif 13 <= hour <= 23:
            word = f"{hour - 12}시"
        else:
            continue
        if word not in words and not re.search(rf"(?<!\d){word}", text):
            words.append(word)
    return f"{text}\n관련 시간: {' '.join(words)}" if words else text
