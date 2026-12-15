"""Activity log routes — 활동 기록 (ADR-039).

활동 기록 라우터 (ADR-039).
Every signed-in role reads (members too, like 연혁); only 집행부 write. No names are returned.
로그인한 모든 역할이 읽고(연혁처럼 부원 포함) 집행부만 쓴다. 이름은 돌려주지 않는다.
"""

from __future__ import annotations

import uuid
from datetime import date
from typing import cast

from fastapi import APIRouter
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.app.activities.vocab import (
    TASTES,
    ActivityKind,
    Taste,
    TeaFamily,
    semester_of,
    semester_range,
)
from api.app.core.clock import now_kst, semester_label
from api.app.core.deps import CurrentUser, SessionDep, StaffUser
from api.app.core.errors import ApiError
from api.app.db.models import Activity, ActivityTea, PantryItem
from api.app.schemas.activities import (
    ActivityIn,
    ActivityListResponse,
    ActivityOut,
    ActivityResponse,
    ActivityTeaOut,
    SemestersResponse,
)

router = APIRouter(prefix="/activities", tags=["activities"])

NOT_FOUND = ("activity_not_found", "기록을 찾을 수 없습니다.")


async def _teas_by_activity(
    session: AsyncSession, ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[ActivityTeaOut]]:
    if not ids:
        return {}
    rows = (
        await session.execute(
            select(ActivityTea, PantryItem.id)
            .outerjoin(PantryItem, ActivityTea.pantry_item_id == PantryItem.id)
            .where(ActivityTea.activity_id.in_(ids))
            .order_by(ActivityTea.activity_id, ActivityTea.position)
        )
    ).all()
    out: dict[uuid.UUID, list[ActivityTeaOut]] = {}
    for tea, pantry_id in rows:
        out.setdefault(tea.activity_id, []).append(
            ActivityTeaOut(
                pantry_item_id=tea.pantry_item_id,
                name=tea.name,
                family=cast(TeaFamily, tea.family),
                in_pantry=pantry_id is not None,
            )
        )
    return out


def _out(activity: Activity, teas: list[ActivityTeaOut]) -> ActivityOut:
    return ActivityOut(
        id=activity.id,
        start_date=activity.start_date,
        end_date=activity.end_date,
        semester=semester_of(activity.start_date),
        kind=cast(ActivityKind, activity.kind),
        title=activity.title,
        place=activity.place,
        attendees=activity.attendees,
        note=activity.note,
        # Skip words dropped from the list since the entry was written (no CHECK on tastes).
        # 기록한 뒤 목록에서 빠진 단어는 건너뛴다 (맛·향에는 CHECK가 없다).
        tastes=cast(list[Taste], [t for t in activity.tastes or [] if t in TASTES]),
        teas=teas,
        created_at=activity.created_at,
        updated_at=activity.updated_at,
    )


async def _one(session: AsyncSession, activity_id: uuid.UUID) -> ActivityOut:
    activity = await session.get(Activity, activity_id)
    if activity is None:
        raise ApiError(404, *NOT_FOUND)
    teas = await _teas_by_activity(session, [activity.id])
    return _out(activity, teas.get(activity.id, []))


async def _check_pantry_links(session: AsyncSession, req: ActivityIn) -> None:
    ids = {tea.pantry_item_id for tea in req.teas if tea.pantry_item_id is not None}
    if not ids:
        return
    found = set(
        (await session.execute(select(PantryItem.id).where(PantryItem.id.in_(ids)))).scalars()
    )
    if found != ids:
        raise ApiError(
            422, "pantry_item_not_found", "찻장에 없는 품목이 있습니다. 다시 골라 주세요."
        )


async def _write_teas(session: AsyncSession, activity_id: uuid.UUID, req: ActivityIn) -> None:
    await session.execute(delete(ActivityTea).where(ActivityTea.activity_id == activity_id))
    for position, tea in enumerate(req.teas):
        session.add(
            ActivityTea(
                activity_id=activity_id,
                position=position,
                pantry_item_id=tea.pantry_item_id,
                name=tea.name,
                family=tea.family,
            )
        )


def _apply(activity: Activity, req: ActivityIn, user_id: uuid.UUID) -> None:
    activity.start_date = req.start_date
    activity.end_date = req.end_date
    activity.kind = req.kind
    activity.title = req.title
    activity.place = req.place
    activity.attendees = req.attendees
    activity.note = req.note
    activity.tastes = list(req.tastes)
    activity.updated_by = user_id


@router.get("")
async def list_activities(
    current_user: CurrentUser,
    session: SessionDep,
    semester: str | None = None,
    kind: ActivityKind | None = None,
) -> ActivityListResponse:
    stmt = select(Activity).order_by(Activity.start_date.desc(), Activity.created_at.desc())
    if semester is not None:
        try:
            first, last = semester_range(semester)
        except ValueError:
            raise ApiError(422, "bad_semester", "학기는 2026-1처럼 적어 주세요.") from None
        stmt = stmt.where(Activity.start_date >= first, Activity.start_date <= last)
    if kind is not None:
        stmt = stmt.where(Activity.kind == kind)
    activities = list((await session.execute(stmt)).scalars())
    teas = await _teas_by_activity(session, [a.id for a in activities])
    return ActivityListResponse(activities=[_out(a, teas.get(a.id, [])) for a in activities])


@router.get("/semesters")
async def list_semesters(current_user: CurrentUser, session: SessionDep) -> SemestersResponse:
    days: list[date] = list((await session.execute(select(Activity.start_date))).scalars())
    current = semester_label(now_kst())
    found = {semester_of(day) for day in days} | {current}

    def key(value: str) -> tuple[int, int]:
        year, half = value.split("-")
        return int(year), int(half)

    return SemestersResponse(semesters=sorted(found, key=key, reverse=True), current=current)


@router.post("", status_code=201)
async def create_activity(
    req: ActivityIn, current_user: StaffUser, session: SessionDep
) -> ActivityResponse:
    await _check_pantry_links(session, req)
    activity = Activity()
    _apply(activity, req, current_user.id)
    session.add(activity)
    await session.flush()
    await _write_teas(session, activity.id, req)
    await session.commit()
    return ActivityResponse(activity=await _one(session, activity.id))


@router.put("/{activity_id}")
async def update_activity(
    activity_id: uuid.UUID, req: ActivityIn, current_user: StaffUser, session: SessionDep
) -> ActivityResponse:
    activity = await session.get(Activity, activity_id)
    if activity is None:
        raise ApiError(404, *NOT_FOUND)
    await _check_pantry_links(session, req)
    _apply(activity, req, current_user.id)
    await _write_teas(session, activity.id, req)
    await session.commit()
    await session.refresh(activity)
    return ActivityResponse(activity=await _one(session, activity.id))


@router.delete("/{activity_id}", status_code=204)
async def delete_activity(
    activity_id: uuid.UUID, current_user: StaffUser, session: SessionDep
) -> None:
    activity = await session.get(Activity, activity_id)
    if activity is None:
        raise ApiError(404, *NOT_FOUND)
    await session.execute(delete(ActivityTea).where(ActivityTea.activity_id == activity_id))
    await session.delete(activity)
    await session.commit()
