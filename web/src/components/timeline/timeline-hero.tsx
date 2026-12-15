"use client";

import Link from "next/link";
import { ChevronDown, NotebookPen, Trophy } from "lucide-react";
import { motion } from "motion/react";

// Smooth "ease out expo"-like curve shared by the page's entrances.
// 페이지 등장 움직임이 함께 쓰는 부드러운 감속 곡선.
export const EASE = [0.22, 1, 0.36, 1] as const;

// Opening screen of the 연혁 page (2026-12-12): the club name rises letter by letter
// over a slow tea-coloured glow. still = the visitor asked for reduced motion.
// 연혁 페이지 첫 화면 (2026-12-12): 동아리 이름이 한 글자씩 떠오르고 뒤에 찻빛이
// 천천히 번진다. still = 방문자가 움직임 줄이기를 켰다.
export function TimelineHero({ founded, still }: { founded: number | null; still: boolean }) {
  const rise = (delay: number) =>
    still
      ? {}
      : {
          initial: { opacity: 0, y: 32, filter: "blur(6px)" },
          animate: { opacity: 1, y: 0, filter: "blur(0px)" },
          transition: { duration: 0.9, delay, ease: EASE },
        };

  return (
    <section className="relative flex min-h-[calc(100dvh-3.5rem-var(--tabbar-h))] flex-col items-center justify-center overflow-hidden px-6 text-center">
      <Glow still={still} />
      <motion.p {...rise(0)} className="relative text-caption-bold tracking-[0.5em] text-taupe">
        茶正多情
      </motion.p>
      <h1 className="relative mt-4 flex font-heading text-7xl font-bold text-ink sm:text-9xl">
        {"다정".split("").map((letter, index) => (
          <motion.span key={letter} {...rise(0.15 + index * 0.12)} className="inline-block">
            {letter}
          </motion.span>
        ))}
      </h1>
      <motion.p
        {...rise(0.5)}
        className="relative mt-6 font-sans text-lg font-medium tracking-[0.3em] text-primary sm:text-xl"
      >
        {founded ?? ""} — PRESENT
      </motion.p>
      <motion.p {...rise(0.65)} className="relative mt-3 text-body-sm text-mocha">
        우리가 걸어온 길
      </motion.p>
      <motion.div {...rise(0.8)} className="relative mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href="/history/hall-of-fame"
          className="inline-flex items-center gap-2 rounded-full bg-[#2C1D15] px-5 py-2.5 text-body-sm font-medium text-[#F1CD86] shadow-[0_8px_24px_-10px_rgba(44,29,21,0.8)] transition-transform hover:-translate-y-0.5"
        >
          <Trophy aria-hidden className="size-4" />
          명예의 전당
        </Link>
        {/* 활동 기록 beside it (2026-12-15): the same pill, quieter, in the page amber.
            옆에 활동 기록 (2026-12-15): 같은 알약을 연혁 호박색으로 조용하게. */}
        <Link
          href="/history/activities"
          className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-canvas/70 px-5 py-2.5 text-body-sm font-medium text-primary transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <NotebookPen aria-hidden className="size-4" />
          활동 기록
        </Link>
      </motion.div>
      <motion.div
        aria-hidden
        className="absolute bottom-8 flex flex-col items-center gap-1 text-caption text-taupe"
        {...(still
          ? {}
          : {
              animate: { y: [0, 8, 0] },
              transition: { duration: 1.8, repeat: Infinity, ease: "easeInOut" },
            })}
      >
        아래로
        <ChevronDown className="size-5" />
      </motion.div>
    </section>
  );
}

// Two soft blurred blobs in the page colour, breathing slowly.
// 페이지 색의 흐릿한 둥근 빛 두 개가 천천히 숨 쉰다.
export function Glow({ still }: { still: boolean }) {
  const breathe = (duration: number) =>
    still
      ? {}
      : {
          animate: { scale: [1, 1.15, 1], opacity: [0.55, 0.8, 0.55] },
          transition: { duration, repeat: Infinity, ease: "easeInOut" as const },
        };
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <motion.div
        {...breathe(9)}
        className="absolute top-[15%] left-[10%] size-72 rounded-full bg-primary/25 blur-3xl sm:size-96"
      />
      <motion.div
        {...breathe(12)}
        className="absolute right-[8%] bottom-[12%] size-64 rounded-full bg-primary-soft blur-3xl sm:size-80"
      />
    </div>
  );
}
