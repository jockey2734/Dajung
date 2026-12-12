"use client";

import { useEffect, useState } from "react";
import { questionsToday, recentDown, type Health } from "@/lib/admin-pulse";
import type { QuotaOverviewOut } from "@/types/admin";
import type { FeedbackListOut } from "@/types/admin-feedback";

export interface Pulse {
  questions: number | null;
  health: Health | null;
  down: { count: number; capped: boolean } | null;
  // 👎 not yet marked as dealt with: the 피드백 tab badge (2026-12-13).
  // 아직 처리 표시가 없는 👎: 피드백 탭 배지 (2026-12-13).
  unresolved: number | null;
}

async function json<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

// One look when the console opens; a failed part shows "—", never an error box.
// The 👎 count is the operator's only: feedback is operator-only (privacy notice).
// 관리자 화면을 열 때 한 번 본다. 실패한 칸은 "—"로, 오류 상자는 띄우지 않는다.
// 👎 수는 운영자만: 피드백은 운영자 전용이다 (개인정보 안내).
export function useAdminPulse(owner: boolean): Pulse {
  const [pulse, setPulse] = useState<Pulse>({ questions: null, health: null, down: null, unresolved: null });
  useEffect(() => {
    let live = true;
    void (async () => {
      const [quota, health, feedback] = await Promise.all([
        json<QuotaOverviewOut>("/api/admin/quota"),
        json<Health>("/api/healthz"),
        owner ? json<FeedbackListOut>("/api/admin/feedback?rating=down&limit=50") : null,
      ]);
      if (!live) return;
      setPulse({
        questions: quota ? questionsToday(quota) : null,
        health,
        down: feedback ? recentDown(feedback.items, feedback.thumbs_down, new Date()) : null,
        unresolved: feedback?.unresolved_down ?? null,
      });
    })();
    return () => {
      live = false;
    };
  }, [owner]);
  return pulse;
}
