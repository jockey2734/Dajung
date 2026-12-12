import type { PantryItemOut, PantryKind, PantryRemainingPct } from "@/types/pantry";

// Pure helpers for the 찻장 page: low-stock rule, 다 마심, filter and counts.
// 찻장 화면용 순수 함수: 부족 규칙, 다 마심, 거르기, 개수.

export const KIND_LABELS: Record<PantryKind, string> = { tea: "차", coffee: "커피", other: "기타" };

export type KindFilter = PantryKind | "all";

// Low only when nothing is left, or the last pack is at 25% or below; the %
// is the open pack, so 3 packs with the open one at 25% are not low
// (운하 2026-12-13).
// 남은 게 없거나 마지막 한 봉지가 25% 이하일 때만 부족. %는 연 봉지 기준이라
// 3봉지 중 연 봉지가 25%여도 부족이 아니다 (운하 2026-12-13).
export function isLow(item: Pick<PantryItemOut, "quantity" | "remaining_pct">): boolean {
  return item.quantity === 0 || (item.quantity <= 1 && item.remaining_pct <= 25);
}

// 다 마심 = the open pack is used up: open the next one (100%), or 0개 if it
// was the last (운하 2026-12-13).
// 다 마심 = 연 봉지를 다 썼다. 다음 봉지를 연다(100%). 마지막이었으면 0개.
export function finishOpenPack(
  item: Pick<PantryItemOut, "quantity">,
): { quantity: number; remaining_pct: PantryRemainingPct } {
  return item.quantity > 1
    ? { quantity: item.quantity - 1, remaining_pct: 100 }
    : { quantity: 0, remaining_pct: 0 };
}

// Items of a kind whose name contains the query; spaces and case do not matter.
// 종류가 맞고 이름에 검색어가 든 항목. 띄어쓰기·대소문자는 상관없다.
export function filterPantry<T extends Pick<PantryItemOut, "name" | "kind">>(
  items: T[],
  kind: KindFilter,
  query: string,
): T[] {
  const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");
  const q = squash(query);
  return items.filter((item) => (kind === "all" || item.kind === kind) && squash(item.name).includes(q));
}

export function pantryCounts(items: Pick<PantryItemOut, "quantity" | "remaining_pct">[]): {
  total: number;
  low: number;
} {
  return { total: items.length, low: items.filter(isLow).length };
}
