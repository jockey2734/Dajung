import type { Role } from "@/types/admin";

// Shared by the admin accounts tab and the personal page.
// 관리자 계정 탭과 개인 페이지가 같이 쓴다.
export const ROLE_LABELS: Record<Role, string> = {
  owner: "관리자",
  president: "회장",
  staff: "운영진",
};
