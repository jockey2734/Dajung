"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";
import { ThumbsDown } from "lucide-react";
import { activeAccounts, downParts } from "@/lib/admin-pulse";
import { useAdminPulse } from "@/lib/use-admin-pulse";
import { cn } from "@/lib/utils";
import type { AdminUserOut } from "@/types/admin";

// A one-row pulse under the header (운하 2026-12-13): active members, today's
// questions, AI health, and for the operator the last 7 days of 👎.
// 머리말 아래 한 줄 상태 (운하 2026-12-13): 활성 부원, 오늘 질문, AI 상태, 운영자에게는
// 최근 7일 👎.
export function AdminPulse({
  users,
  owner,
  onUnresolved,
}: {
  users: AdminUserOut[];
  owner: boolean;
  // Hands the 미처리 👎 count up for the 피드백 tab badge (2026-12-13).
  // 미처리 👎 수를 피드백 탭 배지로 올려 준다 (2026-12-13).
  onUnresolved?: (count: number) => void;
}) {
  const { questions, health, down, unresolved } = useAdminPulse(owner);
  useEffect(() => {
    if (unresolved != null) onUnresolved?.(unresolved);
  }, [unresolved, onUnresolved]);
  const broken = health ? downParts(health) : [];
  const ok = health?.status === "ok";
  return (
    <section
      aria-label="운영 현황"
      className={cn(
        // A plain strip between two hairlines, not a box; big numbers, small labels
        // (운하 2026-12-15).
        // 상자 대신 위아래 얇은 선 사이의 띠. 숫자는 크게, 이름은 작게 (운하 2026-12-15).
        "grid grid-cols-2 border-y border-hairline",
        owner ? "sm:grid-cols-4" : "sm:grid-cols-3",
      )}
    >
      <Tile label="활성 부원" value={`${activeAccounts(users)}명`} />
      <Tile label="오늘 질문" value={questions === null ? "—" : `${questions}회`} />
      <Tile
        label="AI 상태"
        title={broken.length > 0 ? `멈춤: ${broken.join(", ")}` : undefined}
        value={
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                health === null ? "bg-hairline-strong" : ok ? "bg-tea-green" : "bg-semantic-warning",
              )}
            />
            {health === null ? "—" : ok ? "정상" : "점검 필요"}
          </span>
        }
      />
      {owner && (
        <Tile
          label={
            <span className="inline-flex items-center gap-1">
              최근 7일
              <ThumbsDown aria-label="싫어요" className="size-3" />
            </span>
          }
          value={down === null ? "—" : `${down.count}${down.capped ? "+" : ""}건`}
        />
      )}
    </section>
  );
}

function Tile({ label, value, title }: { label: ReactNode; value: ReactNode; title?: string }) {
  return (
    <div
      title={title}
      className="flex flex-col gap-0.5 border-hairline px-4 py-3.5 not-last:border-r max-sm:nth-[2n]:border-r-0 max-sm:nth-[-n+2]:border-b"
    >
      <span className="text-micro text-taupe">{label}</span>
      <span className="text-[22px] leading-8 font-semibold text-ink tabular-nums">{value}</span>
    </div>
  );
}
