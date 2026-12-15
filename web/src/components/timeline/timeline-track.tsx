"use client";

import { useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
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
          {/* Side padding of half the leftover width, so the first and last years
              (2015, the newest) can reach the centre and become the current year
              (운하 2026-12-15: 12vw stopped at 2017 and the year before the last).
              남은 폭의 절반을 양옆 여백으로 둬, 첫 해(2015)와 마지막 해도 가운데에 와서
              현재 해가 된다 (운하 2026-12-15: 12vw는 2017과 마지막 앞 해에서 멈췄다).
              Year numbers alternate top / bottom (운하 improve.md, 2026-12-15), so the
              bottom gets the same 32px room as the top and a full-height card's bottom
              peek stays clear of the progress bar row.
              연도 숫자가 위·아래로 번갈아 나오므로 (운하 improve.md, 2026-12-15) 아래에도
              위와 같은 32px을 둬, 화면 높이를 다 쓴 카드의 아래 숫자가 진행 막대 줄과
              겹치지 않게 한다. */}
          <motion.div
            ref={trackRef}
            style={{ x }}
            className="relative flex h-full w-max gap-10 px-[calc((100vw-min(70vw,28rem))/2)] pt-8 pb-8"
          >
            {groups.map((group, index) => (
              <Panel key={group.year} group={group} peek={index % 2 === 0 ? "top" : "bottom"} />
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
          {/* A 2px hairline, quiet against the cream page (운하 2026-12-15).
              크림색 바탕에 묻히는 2px 실선 (운하 2026-12-15). */}
          <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-mocha/15">
            <motion.div
              data-testid="timeline-progress"
              style={{ scaleX: scrollYProgress }}
              className="h-full origin-left rounded-full bg-mocha/80"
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

function Panel({ group, peek }: { group: YearGroup; peek: "top" | "bottom" }) {
  return (
    // Centred in the row (운하 2026-12-15, after trying top-aligned): short years
    // sit in the middle, and busy years fold to their first events, so no card leaves
    // a void under its neighbours.
    // 줄 가운데 정렬 (운하 2026-12-15, 위쪽 정렬 뒤): 짧은 해는 가운데에 놓이고 바쁜
    // 해는 처음 사건만 보이게 접혀, 이웃 아래에 빈 공간이 생기지 않는다.
    <div className="flex h-full w-[min(70vw,28rem)] shrink-0 flex-col justify-center">
      <YearCard group={group} boxed peek={peek} />
    </div>
  );
}

// Quiet text links, not pills (운하 2026-12-15): muted brown, darker on hover, the
// arrow nudging outward; py-2 px-3 keeps the hit area generous.
// 알약이 아닌 조용한 글자 링크 (운하 2026-12-15): 옅은 갈색, 올리면 진해지고 화살표가
// 바깥으로 살짝 밀린다. py-2 px-3으로 누를 자리는 넉넉하다.
function YearButton({ side, year, onClick }: { side: "left" | "right"; year: number; onClick: () => void }) {
  const left = side === "left";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={left ? `이전 해 ${year}` : `다음 해 ${year}`}
      className={cn(
        "group/year inline-flex w-24 shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-caption-bold text-mocha/80 transition-colors hover:text-espresso focus-visible:outline-2 focus-visible:outline-ring",
        left ? "justify-start" : "justify-end",
      )}
    >
      {left && (
        <ArrowLeft aria-hidden className="size-3.5 transition-transform group-hover/year:-translate-x-0.5" />
      )}
      {year}
      {!left && (
        <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover/year:translate-x-0.5" />
      )}
    </button>
  );
}
