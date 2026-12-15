"""Pantry CRUD routes — S5 feature.

찻장 항목 관리 라우터.
"""

from __future__ import annotations

import uuid
from typing import Any, Literal, cast

from fastapi import APIRouter
from sqlalchemy import select

from api.app.core.deps import CurrentUser, PantryEditor, SessionDep
from api.app.core.errors import ApiError
from api.app.db.models import PantryItem, User
from api.app.schemas.pantry import (
    PANTRY_SKINS,
    CoffeeAlertOut,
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

    await session.delete(item)
    await session.commit()
