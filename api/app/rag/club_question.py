"""Does a question ask about the club itself? (ADR-040)

질문이 동아리 자체를 묻는가? (ADR-040)
Shared by the club_basics node (adds the note) and the closing reminder (keeps the
answer to what the note says).
club_basics 노드(노트를 더함)와 마지막 상기 문구(노트에 적힌 것만 쓰게 함)가 같이 쓴다.
"""

from __future__ import annotations

import re

_CLUB = r"(?:다정|우리\s*동아리|이\s*동아리|동아리)"
# The club as subject ("다정은 …", "다정이 …"), then what it is or where it came from.
# "다정 세미나는 언제 해?" has no particle after 다정, so it stays out.
# 동아리가 주어("다정은 …", "다정이 …")이고, 그 뒤에 정체나 내력을 묻는다.
# "다정 세미나는 언제 해?"는 다정 뒤에 조사가 없어 걸리지 않는다.
_SUBJECT_ASK = re.compile(
    rf"{_CLUB}\s*(?:은|는|이|가|의)\s.*?"
    r"(?:만들|생겼|생긴|생기|창립|설립|창설|시작(?:됐|된|했|하게\s*됐)|역사|몇\s*년|몇\s*살|어느\s*(?:학교|대학|캠퍼스)"
    r"|무슨\s*동아리|어떤\s*동아리|뭐\s*하는|중앙\s*동아리|승격|이름|유래)"
)
# Words that ask about the club wherever they stand: "다정 창립 연도", "다정 이름 뜻".
# 자리와 상관없이 동아리를 묻는 말: "다정 창립 연도", "다정 이름 뜻".
_DIRECT_ASK = re.compile(
    rf"{_CLUB}\s*(?:창립|설립|창설|역사|몇\s*년|몇\s*살|이름\s*(?:뜻|유래)|소개)"
    r"|(?:창립|설립|창설)\s*(?:연도|년도|일|년)"
)


def asks_about_club(question: str) -> bool:
    """True when the question asks what the club is or where it came from.

    질문이 동아리의 정체나 내력을 물으면 True.
    """
    return bool(_SUBJECT_ASK.search(question) or _DIRECT_ASK.search(question))
