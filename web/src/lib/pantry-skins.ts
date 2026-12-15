import type { PantryItemOut, PantryKind, PantrySkin } from "@/types/pantry";

// The 찻장 container skins (운하 brief, 2026-12-15): one list for the shelf and the
// picker. `ready: false` = drawn in a later PR, so the picker leaves it out and the
// shelf shows the kind's default until then.
// 찻장 용기 스킨 (운하 브리프, 2026-12-15): 선반과 고르기가 함께 쓰는 목록.
// `ready: false` = 다음 PR에서 그릴 스킨이라 고르기에서 빼고, 그때까지 선반은 기본 모양.
export interface SkinInfo {
  id: PantrySkin;
  labelKo: string;
  categoryHint: PantryKind;
  ready: boolean;
}

export const PANTRY_SKINS: readonly SkinInfo[] = [
  { id: "dahongpao_red", labelKo: "대홍포 적색 틴", categoryHint: "tea", ready: true },
  { id: "longjing_jade", labelKo: "서호용정 비취 틴", categoryHint: "tea", ready: true },
  { id: "silver_needle_white", labelKo: "백호은침 백자 틴", categoryHint: "tea", ready: true },
  { id: "puerh_cake", labelKo: "운남 보이차 병차", categoryHint: "tea", ready: true },
  { id: "kraft_pouch", labelKo: "크라프트 파우치", categoryHint: "coffee", ready: true },
  { id: "black_pouch", labelKo: "블랙 파우치", categoryHint: "coffee", ready: true },
  { id: "cork_jar", labelKo: "코르크 유리병", categoryHint: "other", ready: true },
];

const BY_ID = new Map(PANTRY_SKINS.map((skin) => [skin.id, skin]));

export function skinInfo(id: PantrySkin): SkinInfo | undefined {
  return BY_ID.get(id);
}

// Tea tins alternate green and crimson by name, the same tin every visit; red teas
// (홍차, 대홍포 …) are always crimson.
// 차 깡통은 이름으로 초록·진홍을 번갈아, 올 때마다 같은 색. 붉은 차(홍차, 대홍포 …)는
// 늘 진홍.
export function tinColour(name: string): "green" | "crimson" {
  if (name.includes("홍")) return "crimson";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash) % 2 === 0 ? "green" : "crimson";
}

// The look when no skin was picked: exactly what the shelf showed before skins
// (운하 2026-12-15: existing items keep their tin colours).
// 스킨을 고르지 않았을 때의 모양: 스킨 이전에 선반이 보여 주던 그대로
// (운하 2026-12-15: 지금 품목은 깡통 색을 그대로 둔다).
export function defaultSkin(kind: PantryKind, name: string): PantrySkin {
  if (kind === "coffee") return "kraft_pouch";
  if (kind === "other") return "cork_jar";
  return tinColour(name) === "crimson" ? "dahongpao_red" : "longjing_jade";
}

export function resolveItemSkin(item: Pick<PantryItemOut, "kind" | "name" | "skin">): PantrySkin {
  const chosen = item.skin ? skinInfo(item.skin) : undefined;
  return chosen?.ready ? chosen.id : defaultSkin(item.kind, item.name);
}

// The puer cake's look for what is left of the open cake (운하 2026-12-15): remaining
// only moves in 25% steps, so each step is one stage, and 0 shows just the wrapper.
// 연 병차의 남은 양에 따른 모습 (운하 2026-12-15): 잔량은 25% 단위라 단계마다 한 모습,
// 0은 포장지만.
export type CakeStage = "wrapped" | "peeled" | "cut" | "chunks" | "empty";

export function cakeStage(pct: number): CakeStage {
  if (pct > 75) return "wrapped";
  if (pct > 50) return "peeled";
  if (pct > 25) return "cut";
  if (pct > 0) return "chunks";
  return "empty";
}
