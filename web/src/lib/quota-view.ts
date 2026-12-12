import type { QuotaOverviewOut, QuotaUserOut } from "@/types/admin";

// 질문 한도 tab readouts (운하 2026-12-13).
// 질문 한도 탭 표시 (운하 2026-12-13).

export type UsageLevel = "none" | "ok" | "warn" | "full";

// No bar without a cap; amber from 80%, red when used up.
// 한도가 없으면 막대 없음. 80%부터 주황, 다 쓰면 빨강.
export function usageLevel(used: number, limit: number | null): UsageLevel {
  if (limit === null) return "none";
  if (used >= limit) return "full";
  return used / limit >= 0.8 ? "warn" : "ok";
}

export function usageText(user: QuotaUserOut): string {
  return `${user.used_today} / ${user.limit ?? "무제한"}`;
}

export function limitLabel(user: QuotaUserOut): string {
  if (user.source === "global_off") return "전체 해제";
  if (user.source === "unlimited") return "무제한";
  const amount = user.limit === null ? "무제한" : `${user.limit}회`;
  // The president's role default has no cap, so it reads 역할 기본 (무제한).
  // 회장의 역할 기본은 한도가 없어 역할 기본 (무제한)으로 읽힌다.
  if (user.source === "custom") return `개별 설정 (${amount})`;
  return `역할 기본 (${amount})`;
}

// "일반 부원 5회 · 집행부 20회 · 회장·운영자 무제한"; empty until the API sends it.
// "일반 부원 5회 · 집행부 20회 · 회장·운영자 무제한". API가 보내기 전엔 비어 있다.
export function roleDefaults(overview: QuotaOverviewOut): { label: string; value: string }[] {
  const limits = overview.role_limits;
  if (!limits) return [];
  const text = (n: number | null | undefined) => (n === null || n === undefined ? "무제한" : `${n}회`);
  const top =
    limits.president === limits.owner
      ? [{ label: "회장·운영자", value: text(limits.owner) }]
      : [
          { label: "회장", value: text(limits.president) },
          { label: "운영자", value: text(limits.owner) },
        ];
  return [
    { label: "일반 부원", value: text(limits.member) },
    { label: "집행부", value: text(limits.staff) },
    ...top,
  ];
}
