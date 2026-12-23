"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

// Sub-pixel slack so a row scrolled to the very end does not keep its fade.
// 끝까지 민 줄에 흐림이 남지 않도록 둔 소수점 오차 여유.
const SLACK = 1;

export type FadeEdges = { left: boolean; right: boolean };

/**
 * Mask class for a sideways-scrolling row: each edge that has more to see fades out,
 * so a pill cut by the screen edge reads as "swipe for more", not as a broken layout
 * (운하 2026-12-23, iPhone check). A mask, not paint, so it suits any background.
 *
 * 옆으로 미는 줄의 마스크 클래스: 더 볼 것이 있는 쪽 끝을 흐리게 해서, 화면 끝에 잘린
 * 알약이 깨진 화면이 아니라 "밀면 더 있음"으로 읽히게 한다 (운하 2026-12-23, 아이폰 점검).
 * 칠이 아닌 마스크라 어떤 바탕에도 맞는다.
 */
export function edgeFadeClass({ left, right }: FadeEdges): string {
  if (left && right) {
    return "[mask-image:linear-gradient(to_right,transparent,black_2.5rem,black_calc(100%-2.5rem),transparent)]";
  }
  if (right) return "[mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)]";
  if (left) return "[mask-image:linear-gradient(to_right,transparent,black_2.5rem)]";
  return "";
}

/**
 * Which edges of a sideways scroller still hide content. Attach `ref` and `onScroll` to
 * the scrolling element and put `fadeClass` on it. Pass `external` when the element
 * already has a ref of its own.
 *
 * 옆으로 미는 요소의 어느 끝에 아직 숨은 내용이 있는지. 미는 요소에 `ref`와 `onScroll`을
 * 달고 `fadeClass`를 붙인다. 요소에 이미 ref가 있으면 `external`로 넘긴다.
 */
export function useEdgeFade<T extends HTMLElement>(external?: RefObject<T | null>) {
  const own = useRef<T>(null);
  const ref = external ?? own;
  const [edges, setEdges] = useState<FadeEdges>({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > SLACK;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - SLACK;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, [ref]);

  // After every render: the row's items can change without the row changing size.
  // 그릴 때마다: 줄의 크기는 그대로인데 안의 항목만 바뀔 수 있다.
  useLayoutEffect(() => {
    measure();
  });

  useEffect(() => {
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (ref.current) observer?.observe(ref.current);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [measure, ref]);

  return { ref, onScroll: measure, edges, fadeClass: edgeFadeClass(edges) };
}
