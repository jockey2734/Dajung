"use client";

import { motion } from "motion/react";
import { EASE } from "@/components/timeline/timeline-hero";

// Opening of the 명예의 전당 (2026-12-12): badge, gold title, one line, rising in turn.
// 명예의 전당 첫 부분 (2026-12-12): 배지, 금빛 제목, 한 줄 소개가 차례로 떠오른다.
export function HallHero({ still }: { still: boolean }) {
  const rise = (delay: number) =>
    still
      ? {}
      : {
          initial: { opacity: 0, y: 24 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.8, delay, ease: EASE },
        };
  return (
    <header className="relative flex flex-col items-center px-6 pt-16 pb-10 text-center sm:pt-24">
      <motion.span
        {...rise(0)}
        className="rounded-full border border-[#E0B25B]/40 bg-[#E0B25B]/10 px-3 py-1 text-caption-bold tracking-[0.3em] text-[#F1CD86]"
      >
        UNSUNG HEROES
      </motion.span>
      {/* The gradient only paints inside the box, so leave room below the glyphs. */}
      {/* 그라데이션은 상자 안에만 칠해져서 글자 아래 여유를 둔다. */}
      <motion.h1
        {...rise(0.12)}
        className="mt-5 bg-[linear-gradient(100deg,#F6E2B3_10%,#E0B25B_45%,#B9822E_80%)] bg-clip-text pb-2 font-heading text-5xl leading-[1.25] font-bold text-transparent sm:text-7xl"
      >
        명예의 전당
      </motion.h1>
      <motion.p {...rise(0.26)} className="mt-4 max-w-md text-body text-[#CDBBA0]">
        다정을 지금의 다정으로 만든 사람들.
      </motion.p>
    </header>
  );
}
