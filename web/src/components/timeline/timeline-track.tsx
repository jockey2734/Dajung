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
          <motion.div ref={trackRef} style={{ x }} className="relative flex h-full w-max gap-10 px-[12vw] py-4">
            {groups.map((group) => (
              <Panel key={group.year} group={group} x={x} />
            ))}
          </motion.div>
        </div>
        {/* Previous / next year flank the progress bar (운하 2026-12-15, was up in the
            screen corners); arrow keys do the same. A blank slot keeps the bar centred
            at the first and last year.
            이전·다음 해는 진행 막대 양옆 (운하 2026-12-15, 전에는 화면 위 구석). 화살표
            키도 같다. 첫 해·마지막 해에는 빈 칸이 막대를 가운데에 둔다. */}
        <div className="relative mx-auto mb-5 flex w-full max-w-5xl items-center gap-4 px-6">
          {prev !== null ? (
            <YearButton side="left" year={prev} onClick={() => onYear(prev)} />
          ) : (
            <span aria-hidden className="w-24 shrink-0" />
          )}
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-primary/15">
            <motion.div
              data-testid="timeline-progress"
              style={{ scaleX: scrollYProgress }}
              className="h-full origin-left rounded-full bg-primary"
            />
          </div>
          {next !== null ? (
            <YearButton side="right" year={next} onClick={() => onYear(next)} />
          ) : (
            <span aria-hidden className="w-24 shrink-0" />
          )}
        </div>
      </div>
    </section>
  );
}

function Panel({ group, x }: { group: YearGroup; x: MotionValue<number> }) {
  const ref = useRef<HTMLDivElement>(null);
  // The year drifts a little against the card, at most 24px either way, so it never
  // reaches the next year's number (운하 2026-12-15: a quarter of the distance did).
  // 연도 숫자가 카드와 반대로 조금 흐른다. 양쪽 최대 24px이라 이웃 해의 숫자에 닿지
  // 않는다 (운하 2026-12-15: 거리의 1/4일 때 닿았다).
  const numberX = useTransform(x, (value) => {
    const panel = ref.current;
    if (!panel) return 0;
    const offCentre = panel.offsetLeft + panel.offsetWidth / 2 + value - window.innerWidth / 2;
    return Math.max(-24, Math.min(24, offCentre * -0.06));
  });
  return (
    // Top-aligned (운하 2026-12-15): every card starts on one line, so each big year
    // number sits at the same height whatever the card's length.
    // 위쪽 정렬 (운하 2026-12-15): 모든 카드가 한 줄에서 시작해, 카드 길이와 상관없이
    // 큰 연도 숫자가 같은 높이에 놓인다.
    <div ref={ref} className="flex h-full w-[min(70vw,28rem)] shrink-0 flex-col justify-start">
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
      className="inline-flex h-9 w-24 shrink-0 items-center justify-center gap-1 rounded-full border border-hairline bg-canvas/85 text-caption-bold text-mocha shadow-sm backdrop-blur-sm transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-ring"
    >
      {left && <ChevronLeft aria-hidden className="size-4" />}
      {year}
      {!left && <ChevronRight aria-hidden className="size-4" />}
    </button>
  );
}
