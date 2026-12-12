"use client";

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { motion, useScroll, useTransform, type MotionValue } from "motion/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Glow } from "@/components/timeline/timeline-hero";
import { YearCard } from "@/components/timeline/year-card";
import type { YearGroup } from "@/lib/timeline";

// Wide screens (2026-12-12): the screen holds still while scrolling down slides the
// year cards from right to left. The section is as tall as the track is wide, so one
// pixel of scroll moves the cards one pixel; header (the overview graph) stays on top.
// 넓은 화면 (2026-12-12): 화면이 멈춘 채 아래로 스크롤하면 연도 카드가 오른쪽에서
// 왼쪽으로 흐른다. 구역 높이를 트랙 너비만큼 잡아 스크롤 1px이 카드 1px을 옮긴다.
// header(요약 그래프)는 위에 머문다.
export function TimelineTrack({
  groups,
  header,
  sectionRef,
  trackRef,
  activeYear,
  onYear,
}: {
  groups: YearGroup[];
  header: ReactNode;
  sectionRef: RefObject<HTMLElement | null>;
  trackRef: RefObject<HTMLDivElement | null>;
  activeYear: number | null;
  onYear: (year: number) => void;
}) {
  const index = groups.findIndex((group) => group.year === activeYear);
  const prev = index > 0 ? groups[index - 1].year : null;
  const next = index >= 0 && index < groups.length - 1 ? groups[index + 1].year : null;
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      const track = trackRef.current;
      if (track) setShift(Math.max(0, track.scrollWidth - window.innerWidth));
    };
    measure();
    window.addEventListener("resize", measure);
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    if (trackRef.current) observer?.observe(trackRef.current);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [trackRef, groups]);

  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ["start start", "end end"] });
  const x = useTransform(scrollYProgress, (progress) => -progress * shift);

  return (
    <section ref={sectionRef} className="relative" style={{ height: `calc(100dvh + ${shift}px)` }}>
      <div className="sticky top-0 flex h-dvh flex-col overflow-hidden">
        <Glow still={false} />
        <div className="relative mx-auto w-full max-w-5xl px-6">{header}</div>
        {/* min-h-0 + h-full give the cards a definite height, so a busy year
            shrinks to the screen and scrolls inside instead of being cut off.
            min-h-0 + h-full로 카드 높이가 정해져, 사건 많은 해가 잘리지 않고 화면에
            맞춰 줄어든 뒤 안에서 스크롤된다. */}
        <div className="relative flex min-h-0 flex-1 items-center">
          {/* Previous / next year (운하 2026-12-13); arrow keys do the same. They sit
              up in the big-year band so they never cover a card's text.
              이전·다음 해 (운하 2026-12-13). 화살표 키도 같다. 큰 연도 숫자 띠에 두어
              카드 글을 가리지 않는다. */}
          {prev !== null && (
            <YearButton side="left" year={prev} onClick={() => onYear(prev)} />
          )}
          {next !== null && (
            <YearButton side="right" year={next} onClick={() => onYear(next)} />
          )}
          <motion.div ref={trackRef} style={{ x }} className="relative flex h-full w-max gap-10 px-[12vw] py-4">
            {groups.map((group) => (
              <Panel key={group.year} group={group} x={x} />
            ))}
          </motion.div>
        </div>
        <div className="relative mx-auto mb-6 h-1 w-full max-w-5xl overflow-hidden rounded-full bg-primary/15 px-6">
          <motion.div
            data-testid="timeline-progress"
            style={{ scaleX: scrollYProgress }}
            className="h-full origin-left rounded-full bg-primary"
          />
        </div>
      </div>
    </section>
  );
}

function Panel({ group, x }: { group: YearGroup; x: MotionValue<number> }) {
  const ref = useRef<HTMLDivElement>(null);
  // The big year drifts against the card: a quarter of its distance from centre.
  // 큰 연도 숫자가 카드와 반대로 흐른다 — 화면 가운데에서 떨어진 거리의 1/4.
  const numberX = useTransform(x, (value) => {
    const panel = ref.current;
    if (!panel) return 0;
    const offCentre = panel.offsetLeft + panel.offsetWidth / 2 + value - window.innerWidth / 2;
    return offCentre * -0.25;
  });
  return (
    <div ref={ref} className="flex h-full w-[min(70vw,28rem)] shrink-0 flex-col justify-center">
      <YearCard group={group} numberX={numberX} boxed />
    </div>
  );
}

function YearButton({ side, year, onClick }: { side: "left" | "right"; year: number; onClick: () => void }) {
  const left = side === "left";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={left ? `이전 해 ${year}` : `다음 해 ${year}`}
      className={`absolute top-3 z-10 inline-flex items-center gap-1 rounded-full border border-hairline bg-canvas/85 px-3 py-1.5 text-caption-bold text-mocha shadow-sm backdrop-blur-sm transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-ring ${left ? "left-4" : "right-4"}`}
    >
      {left && <ChevronLeft aria-hidden className="size-4" />}
      {year}
      {!left && <ChevronRight aria-hidden className="size-4" />}
    </button>
  );
}
