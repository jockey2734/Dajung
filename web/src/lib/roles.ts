import type { Role } from "@/types/admin";

// Shared by the admin accounts tab and the personal page (labels: ADR-034).
// 관리자 계정 탭과 개인 페이지가 같이 쓴다 (표시 이름: ADR-034).
export const ROLE_LABELS: Record<Role, string> = {
  owner: "운영자",
  president: "회장",
  staff: "집행부",
  member: "일반 부원",
};

// Mirrors api/app/core/roles.py is_executive: club documents, the file list,
// uploads and the pantry. Hiding is a convenience — the API enforces it.
// api/app/core/roles.py is_executive와 같다: 동아리 자료·파일 목록·업로드·찻장.
// 숨김은 편의일 뿐 — 실제 차단은 API가 한다.
export function isExecutive(role: Role): boolean {
  return role !== "member";
}

// Normal members only have chat, so there is nothing to switch to (ADR-034).
// null (me failed) keeps every page — the API still guards them.
// 일반 부원은 채팅뿐이라 바꿀 페이지가 없다 (ADR-034).
// null(me 실패)은 다 보여 준다 — API가 여전히 막는다.
// Pages a normal member sees: chat and a view-only 찻장 (ADR-034, 2026-12-10). The club
// history (past presidents, events) is staff-only (운하 2026-12-12).
// 일반 부원이 보는 페이지: 채팅, 보기 전용 찻장 (ADR-034, 2026-12-10). 연혁(역대 회장·
// 사건)은 집행부만 본다 (운하 2026-12-12).
const MEMBER_PAGES: ReadonlySet<string> = new Set(["/chat", "/pantry"]);

// A missing role (me lookup failed) shows every page; the API still refuses.
// 역할을 모르면(me 조회 실패) 모든 페이지를 보인다. 어차피 API가 거절한다.
export function showsPage(role: Role | null, href: string): boolean {
  return role === null || isExecutive(role) || MEMBER_PAGES.has(href);
}

// Executives always; a member only with the 찻장 편집 switch on (ADR-034).
// 집행부는 항상, 일반 부원은 찻장 편집 스위치가 켜졌을 때만 (ADR-034).
export function canEditPantry(me: { role: Role; can_edit_pantry: boolean } | null): boolean {
  return me === null || isExecutive(me.role) || me.can_edit_pantry;
}
