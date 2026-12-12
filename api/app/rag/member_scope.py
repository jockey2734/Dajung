"""What normal members may read: curated tea, coffee, equipment and club-basics notes.

일반 부원이 읽을 수 있는 것: 차·커피·도구 정리 노트와 동아리 기본 정보 노트.

운하 2026-12-09 (ADR-034 amendment): members get answers grounded in the curated notes
under data/knowledge/ for these three topics, never handover, budget, rules,
checklists, current info or raw files. Both permission layers use this one rule: the
Qdrant filter (qdrant_store) and the in-process check (graph/nodes/permission).
운하 2026-12-12: members may also read the club basics (founded 2015, central-club
approval 2020, central club with a room in 학생회관 from 2021) from the one note marked
`doc_type: club_basics`. The full history (past presidents, events) stays staff-only.
운하 2026-12-09 (ADR-034 개정): 일반 부원은 data/knowledge/ 아래 이 세 주제의 정리 노트로
답을 받는다. 인수인계·예산·규칙·체크리스트·현재 정보·원자료는 절대 아니다. 권한 두 겹
(Qdrant 필터, 프로세스 안 재검사)이 이 규칙 하나를 함께 쓴다.
운하 2026-12-12: `doc_type: club_basics` 노트 하나로 동아리 기본 정보(2015 창립, 2020
중앙동아리 승격 확정, 2021 중앙동아리·학생회관 동아리방)도 읽는다. 역대 회장·사건 등
전체 연혁은 집행부만 본다.
"""

from __future__ import annotations

from typing import Any

from qdrant_client.models import FieldCondition, Filter, MatchAny, MatchValue

MEMBER_DOC_TYPES = ("tea_knowledge", "coffee_knowledge", "equipment", "club_basics")


def member_filter() -> Filter:
    return Filter(
        must=[
            FieldCondition(key="curated", match=MatchValue(value=True)),
            FieldCondition(key="restricted", match=MatchValue(value=False)),
            FieldCondition(key="doc_type", match=MatchAny(any=list(MEMBER_DOC_TYPES))),
        ],
        must_not=[FieldCondition(key="sensitivity", match=MatchValue(value="high"))],
    )


def member_may_see(payload: dict[str, Any]) -> bool:
    return (
        payload.get("curated") is True
        and payload.get("restricted") is False
        and payload.get("doc_type") in MEMBER_DOC_TYPES
        and payload.get("sensitivity") != "high"
    )
