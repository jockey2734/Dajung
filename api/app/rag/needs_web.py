"""Questions only a web search can answer: sources, links, news, this year's events.

웹 검색으로만 답할 수 있는 질문: 출처·링크·뉴스·올해 일.
A general-knowledge answer without web search made these up (eval H-04, U6 2026-12-18:
a 2026 prize question got a wrong answer and invented sources, 0 points in both runs).
Where web search is off, such a question gets a fixed reply instead of the model's guess.
Narrow on purpose: words that ask for a source or for news, or a year that is this year
or later. "요즘 마시기 좋은 차" or "최근에 산 차" do not count, and a year in a club
question ("다정 2027년 회비") does not either: that is club business, not news.
웹 검색 없는 일반 지식 답이 이런 질문에 지어내서 답했다 (평가 H-04, U6 2026-12-18: 2026년
상 질문에 틀린 답과 지어낸 출처, 두 회차 모두 0점). 웹 검색이 꺼진 곳에서는 모델 추측
대신 고정 답을 준다. 일부러 좁게 잡는다: 출처나 소식을 묻는 말, 또는 올해 이후 연도.
"요즘 마시기 좋은 차", "최근에 산 차"는 해당하지 않고, 동아리 질문 속 연도("다정 2027년
회비")도 소식이 아니라 동아리 일이라 해당하지 않는다.
"""

from __future__ import annotations

import re

_SOURCE_OR_NEWS = re.compile(
    r"출처|링크|url|참고\s*(?:문헌|자료\s*주소)|뉴스|속보|기사|"
    r"최신\s*(?:소식|뉴스|정보|발표|기록)|최근\s*(?:소식|뉴스|발표)",
    re.IGNORECASE,
)
_YEAR = re.compile(r"(?<!\d)(20\d{2})\s*년")
_CLUB = re.compile(r"다정|동아리|동방|회비|집행부|부원")


def needs_web(question: str, this_year: int) -> bool:
    """True when `question` asks for a source or news, or names this year or later.

    `question`이 출처나 소식을 묻거나 올해 이후 연도를 말하면 True.
    """
    if _SOURCE_OR_NEWS.search(question):
        return True
    if _CLUB.search(question):
        return False
    return any(int(year) >= this_year for year in _YEAR.findall(question))
