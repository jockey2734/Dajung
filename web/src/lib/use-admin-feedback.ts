"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminEscalate } from "@/lib/admin-escalate";
import type { FeedbackFilter, FeedbackItemOut, FeedbackListOut } from "@/types/admin-feedback";

const PAGE_SIZE = 50;

// Rated answers for the owner's 피드백 tab, one page at a time (2026-12-10).
// 운영자 피드백 탭의 평가된 답, 한 쪽씩 (2026-12-10).
export function useAdminFeedback(filter: FeedbackFilter) {
  const escalate = useAdminEscalate();
  const [items, setItems] = useState<FeedbackItemOut[]>([]);
  const [counts, setCounts] = useState({ total: 0, up: 0, down: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
        if (filter !== "all") params.set("rating", filter);
        const res = await fetch(`/api/admin/feedback?${params.toString()}`);
        if (!res.ok) await escalate(res);
        const body = (await res.json()) as FeedbackListOut;
        setItems((prev) => (offset === 0 ? body.items : [...prev, ...body.items]));
        setCounts({ total: body.total, up: body.thumbs_up, down: body.thumbs_down });
        setError(null);
      } catch {
        setError("피드백을 불러오지 못했습니다.");
      } finally {
        setLoading(false);
      }
    },
    [filter, escalate],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const loadMore = useCallback(() => load(items.length), [load, items.length]);

  return { items, counts, loading, error, hasMore: items.length < counts.total, loadMore };
}
