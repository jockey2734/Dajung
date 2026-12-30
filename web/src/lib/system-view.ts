import type { Health } from "@/lib/admin-pulse";
import type { BackupStatusOut } from "@/types/admin";

// 시스템 tab readouts (운하 2026-12-13).
// 시스템 탭 표시 (운하 2026-12-13).

export type Tone = "ok" | "warn";

// 지연 = no run inside the server's window (48h backup / 8d check).
// 지연 = 서버가 정한 기간(백업 48시간 / 점검 8일) 안에 기록이 없다.
export function backupBadge(s: BackupStatusOut): [Tone, string] {
  if (s.last_backup === null) return ["warn", "기록 없음"];
  return s.backup_stale ? ["warn", "지연"] : ["ok", "정상"];
}

export function checkBadge(s: BackupStatusOut): [Tone, string] {
  if (s.last_check === null) return ["warn", "기록 없음"];
  if (!s.last_check.ok) return ["warn", "실패"];
  return s.check_stale ? ["warn", "지연"] : ["ok", "통과"];
}

export const SERVICES: { key: "db" | "qdrant" | "local_llm"; label: string }[] = [
  { key: "db", label: "DB" },
  { key: "qdrant", label: "검색 색인" },
  { key: "local_llm", label: "로컬 모델" },
];

// What needs a look: each warn badge, a failure banner, and each service not "ok".
// 봐야 할 것: 경고 배지마다, 실패 알림, "ok"가 아닌 서비스마다.
export function issueCount(status: BackupStatusOut | null, health: Health | null): number {
  let n = 0;
  if (status) {
    if (backupBadge(status)[0] === "warn") n += 1;
    if (checkBadge(status)[0] === "warn") n += 1;
    if (status.last_failure) n += 1;
  }
  if (health) n += SERVICES.filter(({ key }) => health[key] !== undefined && health[key] !== "ok").length;
  return n;
}
