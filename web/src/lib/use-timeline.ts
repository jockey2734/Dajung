"use client";

import { useEffect, useState } from "react";
import type { Timeline } from "@/types/timeline";

// The club history for the 연혁 page (2026-12-12). The server reads a hand-edited
// file, so a 503 means the file has a typo, not that the server is down.
// 연혁 페이지의 동아리 연혁 (2026-12-12). 서버가 손으로 고치는 파일을 읽으므로 503은
// 서버 장애가 아니라 파일 오타다.
export function useTimeline() {
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await fetch("/api/timeline");
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as Timeline;
        if (!ignore) setTimeline(body);
      } catch {
        if (!ignore) setError("연혁을 불러오지 못했습니다.");
      }
    })();
    return () => {
      ignore = true;
    };
  }, []);

  return { timeline, error, loading: timeline === null && error === null };
}
