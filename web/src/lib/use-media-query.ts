"use client";

import { useEffect, useState } from "react";

// True while the media query matches; false on the server and in browsers (or
// tests) without matchMedia, which gets the phone layout.
// 미디어 쿼리가 맞는 동안 true. 서버와 matchMedia 없는 환경(테스트 포함)은 false —
// 휴대폰 배치를 쓴다.
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}
