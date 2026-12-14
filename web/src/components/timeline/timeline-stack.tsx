"use client";

import { useRef } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import { EASE } from "@/components/timeline/timeline-hero";
import { YearCard } from "@/components/timeline/year-card";
import type { YearGroup } from "@/lib/timeline";

// Phones, and anyone with reduced motion (2026-12-12): year cards stacked top to
// bottom, each rising into view once, with the big year drifting slower than the
// card. A thin bar at the top tracks progress and names the year being read.
// still = reduced motion: no rising, no drifting.
// 휴대폰과 움직임 줄이기 사용자 (2026-12-12): 연도 카드를 위에서 아래로 쌓고, 화면에
// 들어올 때 한 번 떠오르며, 큰 연도 숫자는 카드보다 느리게 흐른다. 위쪽 얇은 막대가
// 진행과 지금 읽는 해를 보인다. still = 움직임 줄이기: 떠오름·흐름 없음.
export function TimelineStack({
  groups,
  activeYear,
  still,
}: {
  groups: YearGroup[];
  activeYear: number | null;
  still: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start center", "end center"] });
  return (
    <div ref={ref} className="relative mx-auto w-full max-w-xl px-4 pb-20">
      <div className="sticky top-0 z-20 -mx-4 bg-page/85 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-center justify-between text-caption text-taupe">
          <span>연혁</span>
          <span className="font-bold text-primary">{activeYear ?? ""}</span>
        </div>
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-primary/15">
          <motion.div
            data-testid="timeline-progress"
            style={{ scaleX: scrollYProgress }}
            className="h-full origin-left rounded-full bg-primary"
          />
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-8">
        {groups.map((group) =>
          still ? (
            <YearCard key={group.year} group={group} />
          ) : (
            <RisingCard key={group.year} group={group} />
          ),
        )}
      </div>
    </div>
  );
}

function RisingCard({ group }: { group: YearGroup }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  // Upward drift only, so the year never slides down onto its card (운하 2026-12-15).
  // 위로만 흐른다. 연도가 카드 위로 내려와 겹치지 않게 (운하 2026-12-15).
  const numberY = useTransform(scrollYProgress, [0, 1], [0, -20]);
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 36 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.8, ease: EASE }}
    >
      <YearCard group={group} numberY={numberY} />
    </motion.div>
  );
}
