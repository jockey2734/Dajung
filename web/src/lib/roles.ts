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
export function showsPageNav(role: Role | null): boolean {
  return role === null || isExecutive(role);
}
