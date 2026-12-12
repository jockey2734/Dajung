"use client";

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { motion, useScroll, useTransform, type MotionValue } from "motion/react";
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
}: {
  groups: YearGroup[];
  header: ReactNode;
  sectionRef: RefObject<HTMLElement | null>;
  trackRef: RefObject<HTMLDivElement | null>;
}) {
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
        <div className="relative flex flex-1 items-center">
          <motion.div ref={trackRef} style={{ x }} className="relative flex w-max gap-10 px-[12vw]">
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
    <div ref={ref} className="w-[min(70vw,28rem)] shrink-0">
      <YearCard group={group} numberX={numberX} />
    </div>
  );
}
