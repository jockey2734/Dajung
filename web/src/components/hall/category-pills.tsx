"use client";

import { motion } from "motion/react";
import { CATEGORY_LABELS, type HallFilter } from "@/lib/hall-of-fame";
import { cn } from "@/lib/utils";

// Category filter (2026-12-12): the gold selection slides between pills.
// 분류 거르기 (2026-12-12): 금빛 선택 표시가 알약 사이를 미끄러진다.
export function CategoryPills({
  filters,
  value,
  onChange,
}: {
  filters: HallFilter[];
  value: HallFilter;
  onChange: (filter: HallFilter) => void;
}) {
  return (
    <div
      role="group"
      aria-label="분류"
      className="mx-auto flex max-w-full gap-1 overflow-x-auto rounded-full border border-[#E0B25B]/20 bg-[#FFF5DA]/5 p-1"
    >
      {filters.map((filter) => {
        const on = filter === value;
        return (
          <button
            key={filter}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(filter)}
            className={cn(
              "relative shrink-0 rounded-full px-4 py-1.5 text-body-sm transition-colors",
              on ? "text-[#2C1D15]" : "text-[#CDBBA0] hover:text-[#FFF5DA]",
            )}
          >
            {on && (
              <motion.span
                layoutId="hall-pill"
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="absolute inset-0 rounded-full bg-[#E0B25B]"
              />
            )}
            <span className="relative">{filter === "all" ? "전체" : CATEGORY_LABELS[filter]}</span>
          </button>
        );
      })}
    </div>
  );
}
