"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

// How far one arrow click moves the strip, in px.
// 화살표 한 번에 띠가 움직이는 거리(px).
export const KIND_STRIP_STEP = 240;

// Sub-pixel slack so a strip scrolled to the very end does not keep its arrow.
// 끝까지 민 띠에 화살표가 남지 않도록 둔 소수점 오차 여유.
const SLACK = 1;

type Edges = { left: boolean; right: boolean };

const ARROW =
  "absolute top-1/2 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full border border-hairline bg-surface/90 text-mocha shadow-xs backdrop-blur-sm transition-colors hover:border-hairline-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:hidden";

// One row of kind pills, swiped or scrolled sideways. Mouse users also get small
// `<` / `>` buttons over the edge fades, shown only while that side has more to see;
// touch screens keep plain swiping (운하 improve.md, 2026-12-15).
// 종류 알약 한 줄. 옆으로 밀거나 스크롤한다. 마우스 사용자에게는 가장자리 흐림 위에
// 작은 `<` / `>` 버튼을 더해, 그쪽에 더 볼 것이 있을 때만 보인다. 터치 화면은 그대로
// 밀어서 넘긴다 (운하 improve.md, 2026-12-15).
export function KindStrip({ contentKey, children }: { contentKey: string; children: ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLButtonElement>(null);
  const rightRef = useRef<HTMLButtonElement>(null);
  // Which arrow should take focus when the focused one disappears at an edge.
  // 포커스된 화살표가 끝에서 사라질 때 포커스를 넘겨받을 화살표.
  const handOff = useRef<"left" | "right" | null>(null);
  const [edges, setEdges] = useState<Edges>({ left: false, right: false });

  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const left = el.scrollLeft > SLACK;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - SLACK;
    const active = document.activeElement;
    if (!left && active === leftRef.current && active) handOff.current = "right";
    if (!right && active === rightRef.current && active) handOff.current = "left";
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  // Re-measure on mount, on resize, and whenever the kinds change.
  // 처음 그릴 때, 크기가 바뀔 때, 종류 목록이 바뀔 때마다 다시 잰다.
  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (scrollerRef.current) observer?.observe(scrollerRef.current);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [measure, contentKey]);

  // Keep keyboard focus on the strip's controls instead of dropping it to the page.
  // 키보드 포커스가 페이지로 떨어지지 않고 띠의 버튼에 남게 한다.
  useEffect(() => {
    const target =
      handOff.current === "left" ? leftRef.current : handOff.current === "right" ? rightRef.current : null;
    handOff.current = null;
    target?.focus();
  }, [edges]);

  const nudge = (direction: -1 | 1) => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    scrollerRef.current?.scrollBy?.({
      left: direction * KIND_STRIP_STEP,
      behavior: reduce ? "auto" : "smooth",
    });
  };

  return (
    <div className="relative">
      {edges.left && (
        <button
          ref={leftRef}
          type="button"
          aria-label="이전 분류 보기"
          onClick={() => nudge(-1)}
          className={cn(ARROW, "left-0")}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
      )}
      {/* The right edge always fades (mask, not paint, so it suits the mesh
          background); the left edge fades too once the strip is scrolled.
          오른쪽 끝은 늘 흐린다(칠이 아닌 마스크라 메시 바탕에도 맞다). 띠를 밀면
          왼쪽 끝도 함께 흐린다. */}
      <div
        ref={scrollerRef}
        role="group"
        aria-label="종류"
        data-kind-bar=""
        onScroll={measure}
        className={cn(
          "flex gap-1.5 overflow-x-auto pr-10 [scrollbar-width:none] max-sm:-mx-4 max-sm:px-4 max-sm:pr-10 [&::-webkit-scrollbar]:hidden",
          edges.left
            ? "[mask-image:linear-gradient(to_right,transparent,black_3rem,black_calc(100%-3rem),transparent)]"
            : "[mask-image:linear-gradient(to_right,black_calc(100%-3rem),transparent)]",
        )}
      >
        {children}
      </div>
      {edges.right && (
        <button
          ref={rightRef}
          type="button"
          aria-label="다음 분류 보기"
          onClick={() => nudge(1)}
          className={cn(ARROW, "right-0")}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
