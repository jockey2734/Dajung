import { canAccessAdmin } from "@/lib/admin-access";
import { showsPage } from "@/lib/roles";
import type { Role } from "@/types/admin";

// Ctrl+K quick navigation helpers (운하 brief, 2026-12-18): the pages a role may open
// and plain text matching. No React here so tests cover the rules directly.
// Ctrl+K 빠른 이동 도우미 (운하 브리프, 2026-12-18): 역할이 열 수 있는 페이지와 글자
// 맞추기. React 없이 두어 규칙을 테스트가 바로 확인한다.

// At most this many rows per data group (sessions, pantry, activities).
// 자료 묶음(대화·찻장·활동)마다 최대 줄 수.
export const QUICK_NAV_PER_GROUP = 5;

export interface QuickPage {
  href: string;
  label: string;
}

// The guide pages that live in the header, then 관리자 for owner·president only.
// 머리에 있는 안내 페이지 둘, 그리고 운영자·회장에게만 관리자.
const GUIDE_PAGES: readonly QuickPage[] = [
  { href: "/guide", label: "이용 안내" },
  { href: "/guide/updates", label: "업데이트 기록" },
];

// Pages the top bar already lets this role open, in that order, then the extras.
// 위 막대가 이 역할에 이미 보여 주는 페이지를 그 순서대로, 그다음 덧붙는 페이지.
export function quickPages(
  role: Role | null,
  pages: readonly QuickPage[],
  minutes = false,
): QuickPage[] {
  const allowed = pages
    .filter(({ href }) => showsPage(role, href, minutes))
    .map(({ href, label }) => ({ href, label }));
  const extras = GUIDE_PAGES.map(({ href, label }) => ({ href, label }));
  if (role !== null && canAccessAdmin(role)) extras.push({ href: "/admin", label: "관리자" });
  return [...allowed, ...extras];
}

// Case-insensitive substring match; an empty query keeps everything.
// 대소문자 무시 부분 문자열; 빈 검색어는 전부 남긴다.
export function matchesQuickQuery(text: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return text.toLowerCase().includes(needle);
}

// Filter with a text picker and an optional cap (pages have no cap).
// 글자 고르개로 거르고 선택적으로 상한을 둔다 (페이지는 상한 없음).
export function filterQuick<T>(
  items: readonly T[],
  query: string,
  text: (item: T) => string,
  limit?: number,
): T[] {
  const found = items.filter((item) => matchesQuickQuery(text(item), query));
  return limit === undefined ? found : found.slice(0, limit);
}
