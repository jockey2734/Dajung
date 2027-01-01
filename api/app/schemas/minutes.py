"""Meeting minutes schemas (ADR-048).

회의록 스키마 (ADR-048).
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

MinutesKind = Literal["regular", "urgent", "other"]
MinutesStatus = Literal["draft", "final"]

MEMO_MAX_CHARS = 200_000

AGENDA_MAX_CHARS = 200
LINE_MAX_CHARS = 1000

AgendaItem = Annotated[str, Field(min_length=1, max_length=AGENDA_MAX_CHARS)]


class _Stripped(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class Attendee(_Stripped):
    name: str = Field(min_length=1, max_length=100)
    department: str | None = Field(default=None, max_length=30)
    position: str | None = Field(default=None, max_length=30)


class MinutesLine(_Stripped):
    text: str = Field(min_length=1, max_length=LINE_MAX_CHARS)
    # Where the line came from: "memo:" and the marks of up to three memo lines
    # (minutes/draft.line_mark); a transcript time later. None = no source found, or the
    # reader may not see the source.
    # 줄의 근거: "memo:"와 메모 줄 표시값 최대 셋(minutes/draft.line_mark). 나중에는 전사문
    # 시각도. None이면 근거를 찾지 못했거나, 읽는 사람이 원문을 볼 수 없다.
    evidence: str | None = Field(default=None, max_length=40)
    # Written by the draft and not touched by a person yet.
    # 초안이 썼고 아직 사람이 고치지 않은 줄.
    by_ai: bool = False


class MinutesTodo(MinutesLine):
    department: str | None = Field(default=None, max_length=30)
    # A date ("2027-01-15") when one could be worked out, else the words as said.
    # 날짜로 바꿀 수 있었으면 날짜("2027-01-15"), 아니면 말한 그대로.
    due: str | None = Field(default=None, max_length=30)
    done: bool = False


class MinutesBody(BaseModel):
    content: list[MinutesLine] = Field(default_factory=list, max_length=300)
    todos: list[MinutesTodo] = Field(default_factory=list, max_length=100)
    etc: list[MinutesLine] = Field(default_factory=list, max_length=100)


def _sane_date(value: date) -> date:
    # The semester folder is named from this date; keep it to years that make sense.
    # 학기 폴더 이름이 이 날짜에서 나온다. 말이 되는 해로 한정한다.
    if not 2000 <= value.year <= 2100:
        raise ValueError("meeting_date out of range")
    return value


MeetingDate = Annotated[date, AfterValidator(_sane_date)]


class MinutesCreate(_Stripped):
    meeting_date: MeetingDate
    kind: MinutesKind = "regular"
    title: str | None = Field(default=None, min_length=1, max_length=100)
    agenda: list[AgendaItem] = Field(default_factory=list, max_length=30)
    attendees: list[Attendee] = Field(default_factory=list, max_length=100)


class MinutesUpdate(_Stripped):
    meeting_date: MeetingDate | None = None
    kind: MinutesKind | None = None
    title: str | None = Field(default=None, min_length=1, max_length=100)
    agenda: list[AgendaItem] | None = Field(default=None, max_length=30)
    attendees: list[Attendee] | None = Field(default=None, max_length=100)
    body: MinutesBody | None = None
    # The saved_at this edit started from. The page saves by itself, so a page left open
    # must not write over what someone else saved since. None = do not check.
    # 이 고침이 시작한 saved_at. 화면이 스스로 저장하므로, 오래 열어 둔 화면이 그 사이 다른
    # 사람이 저장한 것을 덮으면 안 된다. None이면 확인하지 않는다.
    base_saved_at: datetime | None = None


class MinutesSourceUpdate(BaseModel):
    memo: str = Field(max_length=MEMO_MAX_CHARS)
    # The memo_rev this edit started from; the memo keeps no history. None = do not check.
    # 이 고침이 시작한 memo_rev. 메모는 지난 판이 남지 않는다. None이면 확인하지 않는다.
    base_memo_rev: str | None = Field(default=None, max_length=64)


IndexStatus = Literal["pending", "done", "failed"]


class MinutesFinalize(BaseModel):
    # What the page shows; refused when someone saved since.
    # 화면이 보고 있는 것. 그 사이 누가 저장했으면 확정하지 않는다.
    base_saved_at: datetime


class MinutesDraftStart(BaseModel):
    # What the page shows; the draft is refused when either moved on.
    # 화면이 보고 있는 것. 어느 쪽이든 그 사이 바뀌었으면 초안을 쓰지 않는다.
    base_saved_at: datetime
    base_memo_rev: str = Field(max_length=64)


class MinutesDraftOut(BaseModel):
    status: Literal["idle", "running", "done", "failed"]
    message: str | None = None


class MinutesListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    meeting_date: date
    semester: str
    kind: MinutesKind
    title: str
    status: MinutesStatus
    attendee_count: int
    todo_total: int
    todo_done: int
    updated_at: datetime


class MinutesOut(BaseModel):
    id: uuid.UUID
    meeting_date: date
    semester: str
    kind: MinutesKind
    title: str
    status: MinutesStatus
    agenda: list[str]
    attendees: list[Attendee]
    body: MinutesBody
    version: int
    saved_at: datetime
    saved_by_name: str | None
    created_at: datetime
    updated_at: datetime
    # The source (memo, later the transcript and audio) is for that semester's roster only.
    # 원문(메모, 나중에는 전사문과 음성)은 그 학기 명단의 사람만 본다.
    can_see_source: bool
    # Set once confirmed. final_outdated: edited since, so search and the files are behind.
    # 확정하면 정해진다. final_outdated: 그 뒤 고쳐서 검색과 파일이 뒤처져 있다.
    finalized_at: datetime | None
    final_outdated: bool
    index_status: IndexStatus | None
    memo: str | None
    # Changes when the memo does; sent back with the next memo save.
    # 메모가 바뀌면 바뀐다. 다음 메모 저장 때 돌려보낸다.
    memo_rev: str | None


class MinutesVersionSummary(BaseModel):
    version: int
    saved_at: datetime
    saved_by_name: str | None
    current: bool


class MinutesVersionOut(BaseModel):
    version: int
    saved_at: datetime
    saved_by_name: str | None
    meeting_date: date
    kind: MinutesKind
    title: str
    agenda: list[str]
    attendees: list[Attendee]
    body: MinutesBody


class MinutesStatusOut(BaseModel):
    # The switch is on and the asking account is 집행부.
    # 스위치가 켜져 있고 묻는 계정이 집행부다.
    enabled: bool


class MinutesRosterMember(BaseModel):
    name: str
    department: str
    position: str | None


class MinutesRosterOut(BaseModel):
    semester: str
    # Whether the asking account is linked on this semester's roster.
    # 묻는 계정이 이 학기 명단에 연결돼 있는지.
    # Whether this account may write this semester's minutes: on the roster, or the owner.
    # 이 계정이 이 학기 회의록을 쓸 수 있는지: 명단에 연결됐거나 운영자.
    can_write: bool
    members: list[MinutesRosterMember]
