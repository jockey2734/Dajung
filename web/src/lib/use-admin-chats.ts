"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAdminEscalate } from "@/lib/admin-escalate";
import type { ChatDetailOut, ChatListOut, ChatSummaryOut } from "@/types/admin-chats";

const PAGE_SIZE = 50;

export type ChatModelFilter = "" | "local" | "paid";

export interface ChatFilters {
  userId: string;
  includeDeleted: boolean;
  // Already trimmed and debounced by the caller.
  // 호출하는 쪽에서 이미 앞뒤 공백을 빼고 디바운스했다.
  query: string;
  model: ChatModelFilter;
}

// Everyone's chats for the owner's 대화 tab, one page at a time (2026-12-10).
// 운영자 대화 탭의 모든 사람의 대화, 한 쪽씩 (2026-12-10).
export function useAdminChats({ userId, includeDeleted, query, model }: ChatFilters) {
  const escalate = useAdminEscalate();
  const [items, setItems] = useState<ChatSummaryOut[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Typing fires several searches; only the newest may write the list.
  // 입력하면 검색이 여러 번 나가니, 가장 나중 것만 목록에 쓴다.
  const latest = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const ticket = ++latest.current;
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
        if (userId) params.set("user_id", userId);
        if (includeDeleted) params.set("include_deleted", "true");
        if (query) params.set("q", query);
        if (model) params.set("model", model);
        const res = await fetch(`/api/admin/chats?${params.toString()}`);
        if (!res.ok) await escalate(res);
        const body = (await res.json()) as ChatListOut;
        if (ticket !== latest.current) return;
        setItems((prev) => (offset === 0 ? body.items : [...prev, ...body.items]));
        setTotal(body.total);
        setError(null);
      } catch {
        if (ticket === latest.current) setError("대화 목록을 불러오지 못했습니다.");
      } finally {
        if (ticket === latest.current) setLoading(false);
      }
    },
    [userId, includeDeleted, query, model, escalate],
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
