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
