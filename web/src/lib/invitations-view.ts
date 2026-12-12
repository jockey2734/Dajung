import type { InvitationOut } from "@/types/admin";

// 통과번호 tab readouts (운하 2026-12-13).
// 통과번호 탭 표시 (운하 2026-12-13).

export function isActive(row: InvitationOut): boolean {
  return row.status === "활성";
}

// "12월 5일" in the viewer's time zone.
// 보는 사람 시간대로 "12월 5일".
export function monthDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// One format for both kinds: reusable codes count signups ("2명 가입"); the
// single-use codes from before ADR-034 show their one signup and its day.
// 두 종류를 한 형식으로: 재사용 코드는 가입 수 ("2명 가입"), ADR-034 이전 일회용
// 코드는 그 한 번의 가입과 날짜.
export function signupText(row: InvitationOut): string {
  if (row.used_at) return `1명 · ${monthDay(row.used_at)}`;
  return `${row.signups}명 가입`;
}

// Accounts counted but no longer listed (deleted since).
// 수에는 들지만 목록에서 빠진 계정 (그 뒤 삭제됨).
export function goneCount(row: InvitationOut): number {
  const listed = row.signup_names?.length ?? 0;
  const counted = row.used_at ? 1 : row.signups;
  return Math.max(0, counted - listed);
}
