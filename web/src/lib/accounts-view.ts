import type { AdminUserOut } from "@/types/admin";

// 계정 tab filters (운하 2026-12-13): 전체 · 집행부 (everyone who is not a member)
// · 일반 부원, and 중지 only while some account is suspended. Roles count whatever
// the status, so a suspended executive is still under 집행부.
// 계정 탭 필터 (운하 2026-12-13): 전체 · 집행부 (일반 부원이 아닌 모두) · 일반 부원,
// 그리고 중지된 계정이 있을 때만 중지. 역할은 상태와 상관없이 세므로 중지된 집행부도
// 집행부에 든다.
export type AccountFilter = "all" | "executive" | "member" | "suspended";

export function matchesFilter(user: AdminUserOut, filter: AccountFilter): boolean {
  if (filter === "executive") return user.role !== "member";
  if (filter === "member") return user.role === "member";
  if (filter === "suspended") return user.status !== "active";
  return true;
}

// Name, nickname or email, case-insensitive; blank matches everyone.
// 실명·닉네임·이메일, 대소문자 무시. 빈 검색어는 모두와 맞는다.
export function matchesSearch(user: AdminUserOut, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [user.name, user.nickname ?? "", user.email].some((field) => field.toLowerCase().includes(q));
}

export function filterAccounts(users: AdminUserOut[], filter: AccountFilter, query: string) {
  return users.filter((user) => matchesFilter(user, filter) && matchesSearch(user, query));
}

export function accountCounts(users: AdminUserOut[]): Record<AccountFilter, number> {
  return {
    all: users.length,
    executive: users.filter((user) => matchesFilter(user, "executive")).length,
    member: users.filter((user) => matchesFilter(user, "member")).length,
    suspended: users.filter((user) => matchesFilter(user, "suspended")).length,
  };
}
