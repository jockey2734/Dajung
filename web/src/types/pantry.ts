export type PantryKind = "tea" | "coffee" | "other";
export type PantryRemainingPct = 0 | 25 | 50 | 75 | 100;
// Container skins (2026-12-15); null = the kind's default look (lib/pantry-skins.ts).
// 용기 스킨 (2026-12-15). null = 종류별 기본 모양 (lib/pantry-skins.ts).
export type PantrySkin =
  | "dahongpao_red"
  | "longjing_jade"
  | "silver_needle_white"
  | "puerh_cake"
  | "kraft_pouch"
  | "black_pouch"
  | "cork_jar";
export type SortField = "updated_at" | "name" | "remaining_pct";
export type OrderField = "asc" | "desc";

export interface PantryUserOut {
  id: string;
  name: string;
}

export interface PantryItemOut {
  id: string;
  name: string;
  kind: PantryKind;
  remaining_pct: PantryRemainingPct;
  capacity_g: number | null;
  // Packs or tins; remaining_pct is the open one. estimated_g = full packs + the open one.
  // 봉지·통 수. remaining_pct는 연 한 개. estimated_g = 꽉 찬 봉지 + 연 봉지.
  quantity: number;
  estimated_g: number | null;
  note: string | null;
  // Missing on an API from before 0017; both mean the default look.
  // 0017 이전 API에는 없다. 둘 다 기본 모양.
  skin?: PantrySkin | null;
  updated_by: PantryUserOut;
  created_at: string;
  updated_at: string;
}

export interface NewPantryItem {
  name: string;
  kind: PantryKind;
  remaining_pct: PantryRemainingPct;
  capacity_g: number | null;
  quantity: number;
  note: string | null;
  skin?: PantrySkin | null;
}

export const MAX_PANTRY_QUANTITY = 999;

// A typed 수량, or null when it is not a whole number from 0 to 999.
// 입력한 수량. 0~999 정수가 아니면 null.
export function parseQuantity(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return n <= MAX_PANTRY_QUANTITY ? n : null;
}

export interface CoffeeAlertOut {
  alert: boolean;
  total_estimated_g: number;
  threshold_g: number;
}

export interface PantryListResponse {
  items: PantryItemOut[];
  coffee_alert: CoffeeAlertOut;
}

export interface PantryItemResponse {
  item: PantryItemOut;
  coffee_alert: CoffeeAlertOut;
}

// One saved change to an item (운하 2026-12-18). changes = {field: [old, new]}.
// 품목에 저장된 변경 하나 (운하 2026-12-18). changes = {필드: [옛 값, 새 값]}.
export interface PantryChangeOut {
  id: string;
  action: "create" | "update" | "delete";
  changes: Record<string, [unknown, unknown]>;
  changed_by: PantryUserOut;
  changed_at: string;
}
