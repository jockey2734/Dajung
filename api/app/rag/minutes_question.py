"""Whether a question asks for the meeting minutes themselves.

질문이 회의록 자체를 찾는지.

Asked "회의록에서 예산 관련해서 결정한 내용 있어?", the curated process note scored 0.56 and
filled the top; the two minutes that held the decisions scored 0.03 and below and one fell
out of the top 8 (eval D-03, 2026-12-18). When the question names the minutes, the rerank
node puts minutes chunks first. Minutes are president-only (ADR-038), so for everyone else
there is nothing to move.
"회의록에서 예산 관련해서 결정한 내용 있어?"에서 정리 노트가 0.56으로 상위를 채우고, 결정이
적힌 회의록 두 개는 0.03 이하라 하나는 상위 8개 밖으로 밀렸다 (평가 D-03, 2026-12-18).
질문이 회의록을 가리키면 리랭크 노드가 회의록 청크를 앞에 둔다. 회의록은 회장만
본다(ADR-038)라서 다른 사람에게는 옮길 것이 없다.
"""

from __future__ import annotations

import re

_MINUTES = re.compile(r"회의록|회의\s*기록")


def asks_for_minutes(question: str) -> bool:
    """True when the question names the minutes ("회의록", "회의 기록").

    질문이 회의록("회의록", "회의 기록")을 가리키면 True.
    """
    return bool(_MINUTES.search(question))
