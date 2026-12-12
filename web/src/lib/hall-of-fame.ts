import type { HallCategory, Inductee } from "@/types/hall-of-fame";

// Pure helpers for the 명예의 전당 page (2026-12-12).
// 명예의 전당 페이지의 순수 함수 (2026-12-12).

export const CATEGORY_LABELS: Record<HallCategory, string> = {
  operations: "운영",
  events: "행사",
  tea: "차·커피",
  culture: "분위기",
};

const ORDER: HallCategory[] = ["operations", "events", "tea", "culture"];

export type HallFilter = HallCategory | "all";

// "전체" plus only the categories someone is in, in a fixed order.
// "전체"와 사람이 있는 분류만, 정해진 순서로.
export function filtersFor(inductees: Inductee[]): HallFilter[] {
  const present = new Set(inductees.map((inductee) => inductee.category));
  return ["all", ...ORDER.filter((category) => present.has(category))];
}

export function filterInductees(inductees: Inductee[], filter: HallFilter): Inductee[] {
  return filter === "all" ? inductees : inductees.filter((i) => i.category === filter);
}

// "2024-1" → "24-1 입부", the club's usual way of writing a semester.
// "2024-1" → "24-1 입부" — 동아리에서 학기를 쓰는 평소 방식.
export function joinedLabel(joined: string): string {
  return `${joined.slice(2)} 입부`;
}

// Our own pages open in place; outside https links open in a new tab.
// 우리 페이지는 그 자리에서, 바깥 https 링크는 새 탭에서 연다.
export function isExternal(href: string): boolean {
  return href.startsWith("https://");
}
