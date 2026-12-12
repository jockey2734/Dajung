"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminEscalate } from "@/lib/admin-escalate";
import type { FeedbackFilter, FeedbackItemOut, FeedbackListOut } from "@/types/admin-feedback";

const PAGE_SIZE = 50;

// Rated answers for the owner's 피드백 tab, one page at a time (2026-12-10).
// 운영자 피드백 탭의 평가된 답, 한 쪽씩 (2026-12-10).
// unresolvedOnly: 👎 not yet marked as dealt with (운하 2026-12-13).
// unresolvedOnly: 아직 처리 표시가 없는 👎 (운하 2026-12-13).
export function useAdminFeedback(filter: FeedbackFilter, unresolvedOnly = false) {
  const escalate = useAdminEscalate();
  const [items, setItems] = useState<FeedbackItemOut[]>([]);
  const [counts, setCounts] = useState({ total: 0, up: 0, down: 0, unresolved: null as number | null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
        if (filter !== "all") params.set("rating", filter);
        if (unresolvedOnly) params.set("unresolved", "true");
        const res = await fetch(`/api/admin/feedback?${params.toString()}`);
        if (!res.ok) await escalate(res);
        const body = (await res.json()) as FeedbackListOut;
        setItems((prev) => (offset === 0 ? body.items : [...prev, ...body.items]));
        setCounts({
          total: body.total,
          up: body.thumbs_up,
          down: body.thumbs_down,
          unresolved: body.unresolved_down ?? null,
        });
        setError(null);
      } catch {
        setError("피드백을 불러오지 못했습니다.");
      } finally {
        setLoading(false);
      }
    },
    [filter, unresolvedOnly, escalate],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const loadMore = useCallback(() => load(items.length), [load, items.length]);

  // Mark a 👎 as dealt with or back to 미처리. The card stays where it is until the
  // next load, so a mis-click can be undone in place; counts move at once.
  // 👎를 처리 완료 또는 다시 미처리로. 카드는 다음 불러오기까지 제자리에 남아 잘못
  // 누른 것을 바로 되돌릴 수 있다. 개수는 바로 바뀐다.
  const setResolved = useCallback(
    async (id: string, resolved: boolean) => {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}/resolved`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved }),
      });
      if (!res.ok) await escalate(res);
      const body = (await res.json()) as { id: string; resolved_at: string | null };
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, resolved_at: body.resolved_at } : item)));
      setCounts((prev) =>
        prev.unresolved == null ? prev : { ...prev, unresolved: Math.max(0, prev.unresolved + (resolved ? -1 : 1)) },
      );
    },
    [escalate],
  );

  return { items, counts, loading, error, hasMore: items.length < counts.total, loadMore, setResolved };
}
