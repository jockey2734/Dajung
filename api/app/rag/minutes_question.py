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
from typing import Any

from qdrant_client.models import Condition, FieldCondition, Filter, MatchValue, ScoredPoint

from api.app.core.config import settings
from api.app.ingest.metadata import MINUTES_CATEGORY
from api.app.rag.qdrant_store import build_permission_filter, scroll_points

_MINUTES = re.compile(r"회의록|회의\s*기록")


def asks_for_minutes(question: str) -> bool:
    """True when the question names the minutes ("회의록", "회의 기록").

    질문이 회의록("회의록", "회의 기록")을 가리키면 True.
    """
    return bool(_MINUTES.search(question))


def minutes_filter(user: dict[str, str]) -> Filter:
    """Minutes chunks AND the user's permission filter.

    회의록 청크 AND 사용자 권한 필터.
    """
    must: list[Condition | Filter] = [
        FieldCondition(key="category", match=MatchValue(value=MINUTES_CATEGORY))
    ]
    perm = build_permission_filter(user)
    if perm is not None:
        must.append(perm)
    return Filter(must=must)


def with_minutes(
    question: str, user: dict[str, str], hits: list[ScoredPoint]
) -> list[dict[str, Any]]:
    """Search hits as candidates, plus every visible minutes chunk when the question
    names the minutes.

    검색 결과를 후보로 만들고, 질문이 회의록을 가리키면 볼 수 있는 회의록 청크를 모두
    더한다.
    Asked about "예산", search missed the minutes that recorded 회비 decisions (eval D-03,
    2026-12-18). The minutes are few, so all of them go to the reranker; the permission
    filter is the same one search uses, so nobody gets a chunk search would not give them.
    "예산"으로 물으면 검색이 회비 결정이 적힌 회의록을 놓쳤다 (평가 D-03, 2026-12-18).
    회의록은 적어서 모두 리랭커로 보낸다. 권한 필터는 검색과 같아서 검색이 주지 않을
    청크를 받는 사람은 없다.
    """
    candidates = [{"payload": hit.payload, "score": hit.score} for hit in hits]
    if not asks_for_minutes(question):
        return candidates
    seen = {str(hit.id) for hit in hits}
    extra = [
        {"payload": point.payload, "score": 0.0}
        for point in scroll_points(minutes_filter(user), settings.minutes_max_chunks)
        if str(point.id) not in seen
    ]
    return [*candidates, *extra]
