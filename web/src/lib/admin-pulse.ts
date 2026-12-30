import type { AdminUserOut, QuotaOverviewOut } from "@/types/admin";
import type { FeedbackItemOut } from "@/types/admin-feedback";

// The admin console's status strip (2026-12-13): small counts from data the page
// already has, no new server endpoint.
// 관리자 화면 상태 줄 (2026-12-13): 이미 있는 데이터로 센 작은 숫자들, 새 서버 API 없음.

export interface Health {
  status: string;
  db?: string;
  qdrant?: string;
  local_llm?: string;
}

const PARTS: [keyof Health, string][] = [
  ["db", "DB"],
  ["qdrant", "검색 색인"],
  ["local_llm", "로컬 모델"],
];

export function activeAccounts(users: AdminUserOut[]): number {
  return users.filter((user) => user.status === "active").length;
}

export function questionsToday(quota: QuotaOverviewOut): number {
  return quota.users.reduce((sum, user) => sum + user.used_today, 0);
}

// 👎 rated in the last `days`. Items come newest first; when every fetched item is
// inside the window there may be more, so `capped` says to show "N+".
// 최근 `days`일 안의 👎. 항목은 최신순이다. 받은 것이 모두 기간 안이면 더 있을 수 있어
// `capped`로 "N+"를 표시한다.
export function recentDown(
  items: FeedbackItemOut[],
  total: number,
  now: Date,
  days = 7,
): { count: number; capped: boolean } {
  const since = now.getTime() - days * 24 * 60 * 60 * 1000;
  const count = items.filter((item) => new Date(item.rated_at).getTime() >= since).length;
  return { count, capped: count === items.length && items.length < total };
}

// Which parts are down, in Korean; empty when all is well.
// 멈춘 부분 이름 (한국어). 모두 정상이면 빈 배열.
export function downParts(health: Health): string[] {
  return PARTS.filter(([key]) => health[key] !== undefined && health[key] !== "ok").map(
    ([, label]) => label,
  );
}
