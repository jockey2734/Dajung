"""Club history timeline for every signed-in role, members included (2026-12-12).

로그인한 모든 역할(부원 포함)이 보는 동아리 연혁 타임라인 (2026-12-12).

The data is a server-side file (data/timeline.yaml) edited by hand; there is no edit
endpoint by design (spec 2026-12-12, option B).

데이터는 손으로 고치는 서버 파일(data/timeline.yaml)이다. 편집 API는 일부러 없다
(2026-12-12 설계, B안).
"""

from __future__ import annotations

from fastapi import APIRouter

from api.app.core.deps import CurrentUser
from api.app.core.errors import ApiError
from api.app.schemas.timeline import PresidentTermOut, TimelineEventOut, TimelineOut
from api.app.timeline.load import TimelineError, load_timeline

router = APIRouter(prefix="/timeline", tags=["timeline"])


@router.get("")
async def get_timeline(current: CurrentUser) -> TimelineOut:
    """President terms and events, oldest first; empty until the file exists.

    회장 임기와 사건을 오래된 순으로. 파일이 생기기 전에는 비어 있다.
    """
    try:
        timeline = load_timeline()
    except TimelineError as exc:
        raise ApiError(503, "timeline_unavailable", "연혁을 불러오지 못했습니다.") from exc
    if timeline is None:
        return TimelineOut(founded=None, presidents=[], events=[])
    presidents = sorted(timeline.presidents, key=lambda term: term.start)
    events = sorted(timeline.events, key=lambda event: event.date)
    return TimelineOut(
        founded=timeline.founded,
        presidents=[
            PresidentTermOut(name=term.name, start=term.start, end=term.end) for term in presidents
        ],
        events=[
            TimelineEventOut(
                date=event.date,
                year=event.year,
                title=event.title,
                kind=event.kind,
                description=event.description,
            )
            for event in events
        ],
    )
