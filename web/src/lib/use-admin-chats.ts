"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminEscalate } from "@/lib/admin-escalate";
import type { ChatDetailOut, ChatListOut, ChatSummaryOut } from "@/types/admin-chats";

const PAGE_SIZE = 50;

// Everyone's chats for the owner's 대화 tab, one page at a time (2026-12-10).
// 운영자 대화 탭의 모든 사람의 대화, 한 쪽씩 (2026-12-10).
export function useAdminChats(userId: string, includeDeleted: boolean) {
  const escalate = useAdminEscalate();
  const [items, setItems] = useState<ChatSummaryOut[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
        if (userId) params.set("user_id", userId);
        if (includeDeleted) params.set("include_deleted", "true");
        const res = await fetch(`/api/admin/chats?${params.toString()}`);
        if (!res.ok) await escalate(res);
        const body = (await res.json()) as ChatListOut;
        setItems((prev) => (offset === 0 ? body.items : [...prev, ...body.items]));
        setTotal(body.total);
        setError(null);
      } catch {
        setError("대화 목록을 불러오지 못했습니다.");
      } finally {
        setLoading(false);
      }
    },
    [userId, includeDeleted, escalate],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const loadMore = useCallback(() => load(items.length), [load, items.length]);

  return { items, total, loading, error, hasMore: items.length < total, loadMore };
}

export function useAdminChat(chatId: string | null) {
  const escalate = useAdminEscalate();
  const [chat, setChat] = useState<ChatDetailOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chatId) {
      setChat(null);
      return;
    }
    let ignore = false;
    setChat(null);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/admin/chats/${chatId}`);
        if (!res.ok) await escalate(res);
        const body = (await res.json()) as ChatDetailOut;
        if (!ignore) setChat(body);
      } catch {
        if (!ignore) setError("대화를 불러오지 못했습니다.");
      }
    })();
    return () => {
      ignore = true;
    };
  }, [chatId, escalate]);

  return { chat, error };
}
