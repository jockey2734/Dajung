"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { CategoryPills } from "@/components/hall/category-pills";
import { HallHero } from "@/components/hall/hall-hero";
import { InducteeCard } from "@/components/hall/inductee-card";
import { InducteeDialog } from "@/components/hall/inductee-dialog";
import { EASE } from "@/components/timeline/timeline-hero";
import { filterInductees, filtersFor, type HallFilter } from "@/lib/hall-of-fame";
import { useHallOfFame } from "@/lib/use-hall-of-fame";
import { useMediaQuery } from "@/lib/use-media-query";

// The 명예의 전당 page (2026-12-12): people the operator asked and who agreed, read
// from a server file. A dark espresso room with a gold spotlight; cards filter by
// category and open into the person's story.
// 명예의 전당 페이지 (2026-12-12): 운영자가 묻고 동의한 사람들, 서버 파일에서 읽는다.
// 금빛 조명이 비추는 어두운 에스프레소 방. 카드는 분류로 거르고 누르면 이야기가 열린다.
export function HallClient() {
  const { hall, error, loading } = useHallOfFame();
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [filter, setFilter] = useState<HallFilter>("all");
  // Index into the cards on screen, so ‹ › in the popup walk the same order.
  // 화면에 보이는 카드의 순번 — 팝업의 ‹ ›가 같은 순서로 걷는다.
  const [open, setOpen] = useState<number | null>(null);
  const inductees = useMemo(() => hall?.inductees ?? [], [hall]);
  const shown = filterInductees(inductees, filter);
  const filters = filtersFor(inductees);

  return (
    <div className="relative isolate flex-1 overflow-hidden bg-[radial-gradient(ellipse_at_top,#3A2619_0%,#2C1D15_45%,#1E140E_100%)] pb-20 text-[#FFF5DA]">
      <Spotlight />
      <div className="relative mx-auto w-full max-w-6xl px-4 sm:px-6">
        <Link
          href="/history"
          className="mt-4 inline-flex items-center gap-1 text-caption text-[#CDBBA0] hover:text-[#FFF5DA]"
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          연혁
        </Link>
        <HallHero still={still} />

        {loading && <p className="text-center text-[#CDBBA0]">불러오는 중…</p>}
        {error && (
          <p role="alert" className="text-center text-[#F2A8A0]">
            {error}
          </p>
        )}
        {hall && inductees.length === 0 && (
          <p className="mx-auto max-w-sm rounded-2xl border border-[#E0B25B]/20 px-6 py-10 text-center text-[#CDBBA0]">
            아직 명예의 전당이 비어 있습니다.
          </p>
        )}

        {inductees.length > 0 && (
          <>
            {/* Pills only once there are two categories to choose between (운하 2026-12-13).
                분류가 둘 이상일 때만 알약을 보인다 (운하 2026-12-13). */}
            {filters.length > 2 ? (
              <div className="flex justify-center pb-8">
                <CategoryPills filters={filters} value={filter} onChange={setFilter} />
              </div>
            ) : (
              <div className="pb-4" />
            )}
            {/* Wrapping flex instead of a grid, so a short last row sits in the middle. */}
            {/* 그리드 대신 줄바꿈 flex — 덜 찬 마지막 줄이 가운데에 온다. */}
            <motion.ul layout={!still} className="flex flex-wrap justify-center gap-6">
              <AnimatePresence mode="popLayout" initial={false}>
                {shown.map((inductee, index) => (
                  <motion.li
                    key={`${inductee.name}-${inductee.cohort}`}
                    layout={!still}
                    initial={still ? false : { opacity: 0, y: 28 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    exit={still ? undefined : { opacity: 0, scale: 0.96 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.6, delay: still ? 0 : (index % 3) * 0.08, ease: EASE }}
                    className="relative w-full sm:w-[calc((100%-1.5rem)/2)] lg:w-[calc((100%-3rem)/3)]"
                  >
                    {inductee.featured && (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -inset-6 -z-10 rounded-full bg-[radial-gradient(circle,rgba(224,178,91,0.3),transparent_65%)] blur-2xl"
                      />
                    )}
                    <InducteeCard inductee={inductee} still={still} onOpen={() => setOpen(index)} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          </>
        )}
      </div>
      <InducteeDialog
        inductee={open === null ? null : (shown[open] ?? null)}
        position={open === null ? null : { index: open, total: shown.length }}
        onMove={(step) => setOpen((at) => (at === null ? at : (at + step + shown.length) % shown.length))}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}

// Two soft lights from above, amber and a faint cool one, like a gallery.
// 위에서 비추는 부드러운 빛 두 개 — 호박빛과 희미한 찬빛, 전시실처럼.
function Spotlight() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute -top-40 left-1/2 h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-[#E0B25B]/18 blur-3xl" />
      <div className="absolute top-1/3 -right-32 h-80 w-80 rounded-full bg-[#8C7BB0]/10 blur-3xl" />
    </div>
  );
}
