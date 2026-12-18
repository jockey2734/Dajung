"""Pantry CRUD routes — S5 feature.

찻장 항목 관리 라우터.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any, Literal, cast

from fastapi import APIRouter
from sqlalchemy import select

from api.app.core.deps import CurrentUser, PantryEditor, SessionDep
from api.app.core.errors import ApiError
from api.app.db.models import PantryChange, PantryItem, User
from api.app.schemas.pantry import (
    PANTRY_SKINS,
    CoffeeAlertOut,
    PantryChangeOut,
    PantryChangesResponse,
    PantryItemCreate,
    PantryItemOut,
    PantryItemResponse,
    PantryItemUpdate,
    PantryListResponse,
    PantrySkin,
    PantryUserOut,
)

router = APIRouter(prefix="/pantry", tags=["pantry"])

COFFEE_ALERT_THRESHOLD_G = 500

# Fields the change history records, in display order (운하 2026-12-18).
# 변경 기록이 남기는 필드, 보이는 순서 (운하 2026-12-18).
TRACKED_FIELDS = ("name", "kind", "remaining_pct", "quantity", "capacity_g", "note", "skin")
CHANGES_LIMIT = 50


def _snapshot(item: PantryItem) -> dict[str, Any]:
    return {field: getattr(item, field) for field in TRACKED_FIELDS}


def _record_change(
    session: SessionDep,
    item: PantryItem,
    action: Literal["create", "update", "delete"],
    before: dict[str, Any],
    after: dict[str, Any],
    user: User,
) -> bool:
    """Add a history row for the fields that differ; return False when nothing changed.

    달라진 필드만 기록 행으로 더한다. 바뀐 것이 없으면 False.
    """
    changes = {
        field: [before.get(field), after.get(field)]
        for field in TRACKED_FIELDS
        if before.get(field) != after.get(field)
    }
    if not changes:
        return False
    session.add(
        PantryChange(
            item_id=item.id,
            item_name=item.name,
            action=action,
            changes=changes,
            changed_by=user.id,
            # Set here, not by the database clock, so saves a moment apart keep their order.
            # DB 시계가 아니라 여기서 정한다: 잠깐 사이의 저장도 순서가 지켜진다.
            changed_at=datetime.now(UTC),
        )
    )
    return True


def estimated_grams(item: PantryItem) -> int | None:
    """Grams left: full packs plus the open one at remaining_pct; None without a weight.

    남은 그램: 꽉 찬 봉지들 + remaining_pct만큼 남은 연 봉지. 무게가 없으면 None.
    운하, 2026-12-05: 잔량% applies only to the one open pack — 200 g x 3 at 50% = 500 g.
    운하 2026-12-05: 잔량%는 연 한 봉지에만 적용 — 200g x 3, 50%면 500g.
    """
    if item.capacity_g is None:
        return None
    if item.quantity <= 0:
        return 0
    return item.capacity_g * (item.quantity - 1) + item.capacity_g * item.remaining_pct // 100


def _build_item_out(item: PantryItem, user: User) -> PantryItemOut:
    # Any kind may carry a weight; the low-stock banner below still counts coffee only.
    # 어떤 종류든 무게를 적을 수 있다. 아래 부족 배너는 여전히 커피만 센다.
    return PantryItemOut(
        id=item.id,
        name=item.name,
        kind=cast(Literal["tea", "coffee", "other"], item.kind),
        remaining_pct=cast(Literal[0, 25, 50, 75, 100], item.remaining_pct),
        capacity_g=item.capacity_g,
        quantity=item.quantity,
        estimated_g=estimated_grams(item),
        note=item.note,
        # A skin no longer offered reads back as the default look.
        # 더는 없는 스킨은 기본 모양으로 읽힌다.
        skin=cast(PantrySkin, item.skin) if item.skin in PANTRY_SKINS else None,
        updated_by=PantryUserOut(id=user.id, name=user.name),
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _calculate_coffee_alert(items: list[PantryItem]) -> CoffeeAlertOut:
    total = sum(estimated_grams(item) or 0 for item in items if item.kind == "coffee")
    return CoffeeAlertOut(
        alert=total < COFFEE_ALERT_THRESHOLD_G,
        total_estimated_g=total,
        threshold_g=COFFEE_ALERT_THRESHOLD_G,
    )


@router.get("")
async def get_pantry_items(
    current_user: CurrentUser,
    session: SessionDep,
    sort: Literal["updated_at", "name", "remaining_pct"] = "updated_at",
    order: Literal["asc", "desc"] = "desc",
) -> PantryListResponse:
    # We join with User to get updated_by details.
    stmt = select(PantryItem, User).join(User, PantryItem.updated_by == User.id)

    col: Any = PantryItem.updated_at
    if sort == "name":
        col = PantryItem.name
    elif sort == "remaining_pct":
        col = PantryItem.remaining_pct

    stmt = stmt.order_by(col.asc()) if order == "asc" else stmt.order_by(col.desc())

    result = await session.execute(stmt)
    rows = result.all()

    pantry_items = [row[0] for row in rows]

    out_items = [_build_item_out(row[0], row[1]) for row in rows]
    coffee_alert = _calculate_coffee_alert(pantry_items)

    return PantryListResponse(items=out_items, coffee_alert=coffee_alert)


@router.post("", status_code=201)
async def create_pantry_item(
    req: PantryItemCreate, current_user: PantryEditor, session: SessionDep
) -> PantryItemResponse:
    new_item = PantryItem(
        name=req.name,
        kind=req.kind,
        remaining_pct=req.remaining_pct,
        capacity_g=req.capacity_g,
        quantity=req.quantity,
        note=req.note,
        skin=req.skin,
        updated_by=current_user.id,
    )
    session.add(new_item)
    await session.flush()
    _record_change(session, new_item, "create", {}, _snapshot(new_item), current_user)
    await session.commit()
    await session.refresh(new_item)

    # Recalculate coffee alert for the response
    all_items_stmt = select(PantryItem)
    all_items_res = await session.execute(all_items_stmt)
    all_items = [row[0] for row in all_items_res.all()]
    coffee_alert = _calculate_coffee_alert(all_items)

    return PantryItemResponse(
        item=_build_item_out(new_item, current_user), coffee_alert=coffee_alert
    )


@router.patch("/{item_id}")
async def update_pantry_item(
    item_id: uuid.UUID,
    req: PantryItemUpdate,
    current_user: PantryEditor,
    session: SessionDep,
) -> PantryItemResponse:
    stmt = select(PantryItem).where(PantryItem.id == item_id)
    result = await session.execute(stmt)
    item = result.scalar_one_or_none()
    if not item:
        raise ApiError(404, "item_not_found", "항목을 찾을 수 없습니다.")

    before = _snapshot(item)
    if req.name is not None:
        item.name = req.name
    if req.kind is not None:
        item.kind = req.kind
    if req.remaining_pct is not None:
        item.remaining_pct = req.remaining_pct
    if "capacity_g" in req.model_fields_set:
        item.capacity_g = req.capacity_g
    if req.quantity is not None:
        item.quantity = req.quantity
    if "note" in req.model_fields_set:
        item.note = req.note
    if "skin" in req.model_fields_set:
        item.skin = req.skin

    # A save that changes nothing leaves no history row.
    # 아무것도 바꾸지 않은 저장은 기록 행을 남기지 않는다.
    _record_change(session, item, "update", before, _snapshot(item), current_user)
    item.updated_by = current_user.id
    await session.commit()
    await session.refresh(item)

    all_items_stmt = select(PantryItem)
    all_items_res = await session.execute(all_items_stmt)
    all_items = [row[0] for row in all_items_res.all()]
    coffee_alert = _calculate_coffee_alert(all_items)

    return PantryItemResponse(item=_build_item_out(item, current_user), coffee_alert=coffee_alert)


@router.delete("/{item_id}", status_code=204)
async def delete_pantry_item(
    item_id: uuid.UUID,
    current_user: PantryEditor,
    session: SessionDep,
) -> None:
    stmt = select(PantryItem).where(PantryItem.id == item_id)
    result = await session.execute(stmt)
    item = result.scalar_one_or_none()
    if not item:
        raise ApiError(404, "item_not_found", "항목을 찾을 수 없습니다.")

    # The last state stays in the history with the item's name (운하 2026-12-18).
    # 마지막 상태가 품목 이름과 함께 기록에 남는다 (운하 2026-12-18).
    _record_change(session, item, "delete", _snapshot(item), {}, current_user)
    await session.delete(item)
    await session.commit()


@router.get("/{item_id}/changes")
async def list_pantry_changes(
    item_id: uuid.UUID,
    current_user: PantryEditor,
    session: SessionDep,
) -> PantryChangesResponse:
    """Change history of one item, newest first. Only people who can edit see it.

    품목 하나의 변경 기록, 최신이 먼저. 편집할 수 있는 사람만 본다 (운하 2026-12-18).
    """
    del current_user
    item = await session.get(PantryItem, item_id)
    if item is None:
        raise ApiError(404, "item_not_found", "항목을 찾을 수 없습니다.")
    stmt = (
        select(PantryChange, User)
        .join(User, PantryChange.changed_by == User.id)
        .where(PantryChange.item_id == item_id)
        .order_by(PantryChange.changed_at.desc(), PantryChange.id)
        .limit(CHANGES_LIMIT)
    )
    rows = (await session.execute(stmt)).all()
    return PantryChangesResponse(
        changes=[
            PantryChangeOut(
                id=change.id,
                action=cast(Literal["create", "update", "delete"], change.action),
                changes=change.changes,
                changed_by=PantryUserOut(id=user.id, name=user.name),
                changed_at=change.changed_at,
            )
            for change, user in rows
        ]
    )
