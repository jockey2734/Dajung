"""Pantry schemas — S5 feature.

찻장 요청/응답 스키마.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field

# Container skins on the standing 찻장 (2026-12-15). null = the kind's default look.
# Not a DB CHECK: a new skin needs only this line, and a retired one reads back as null.
# 서 있는 찻장의 용기 스킨 (2026-12-15). null = 종류별 기본 모양.
# DB CHECK가 아니라서 새 스킨은 이 줄만 고치면 되고, 뺀 스킨은 null로 읽힌다.
PantrySkin = Literal[
    "dahongpao_red",
    "longjing_jade",
    "silver_needle_white",
    "puerh_cake",
    "kraft_pouch",
    "black_pouch",
    "cork_jar",
]
PANTRY_SKINS: tuple[str, ...] = get_args(PantrySkin)


class PantryUserOut(BaseModel):
    id: uuid.UUID
    name: str


class PantryItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["tea", "coffee", "other"]
    remaining_pct: Literal[0, 25, 50, 75, 100]
    capacity_g: int | None = None
    # Packs or tins; remaining_pct is the open one. 0 = none left.
    # 봉지·통 수. remaining_pct는 연 한 개의 잔량. 0 = 남은 것 없음.
    quantity: int = Field(1, ge=0, le=999)
    note: str | None = None
    skin: PantrySkin | None = None


class PantryItemUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=100)
    kind: Literal["tea", "coffee", "other"] | None = None
    remaining_pct: Literal[0, 25, 50, 75, 100] | None = None
    capacity_g: int | None = None
    quantity: int | None = Field(None, ge=0, le=999)
    note: str | None = None
    # Sent as null = back to the kind's default look; left out = unchanged.
    # null로 보내면 종류별 기본 모양으로, 빼면 그대로.
    skin: PantrySkin | None = None


class PantryItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    kind: Literal["tea", "coffee", "other"]
    remaining_pct: Literal[0, 25, 50, 75, 100]
    capacity_g: int | None
    quantity: int
    estimated_g: int | None
    note: str | None
    skin: PantrySkin | None
    updated_by: PantryUserOut
    created_at: datetime
    updated_at: datetime


class CoffeeAlertOut(BaseModel):
    alert: bool
    total_estimated_g: int
    threshold_g: int


class PantryListResponse(BaseModel):
    items: list[PantryItemOut]
    coffee_alert: CoffeeAlertOut


class PantryItemResponse(BaseModel):
    item: PantryItemOut
    coffee_alert: CoffeeAlertOut


class PantryChangeOut(BaseModel):
    """One saved change, newest first in the list (운하 2026-12-18: names shown).

    저장된 변경 하나. 목록은 최신이 먼저 (운하 2026-12-18: 이름을 보인다).
    """

    id: uuid.UUID
    action: Literal["create", "update", "delete"]
    # {field: [old, new]}
    # {필드: [옛 값, 새 값]}
    changes: dict[str, list[Any]]
    changed_by: PantryUserOut
    changed_at: datetime


class PantryChangesResponse(BaseModel):
    changes: list[PantryChangeOut]
