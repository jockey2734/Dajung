"use client";

import { useEffect, useState } from "react";
import type { HallOfFame } from "@/types/hall-of-fame";

// The 명예의 전당 list (2026-12-12). A 503 means the server file has a typo.
// 명예의 전당 목록 (2026-12-12). 503은 서버 파일 오타다.
export function useHallOfFame() {
  const [hall, setHall] = useState<HallOfFame | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await fetch("/api/hall-of-fame");
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as HallOfFame;
        if (!ignore) setHall(body);
      } catch {
        if (!ignore) setError("명예의 전당을 불러오지 못했습니다.");
      }
    })();
    return () => {
      ignore = true;
    };
  }, []);

  return { hall, error, loading: hall === null && error === null };
}
