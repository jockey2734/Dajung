"use client";

import { motion, type MotionValue } from "motion/react";
import { formatDate } from "@/lib/timeline";
import { cn } from "@/lib/utils";
import type { YearGroup } from "@/lib/timeline";

// One year of club history (2026-12-12): a huge faded year number behind a glass
// card listing that year's presidents and events. The number's motion values come
// from the layout around it, so it drifts at a different speed (parallax).
// 동아리 연혁의 한 해 (2026-12-12): 큰 반투명 연도 숫자 위에 그해 회장과 사건을 적은
// 유리 카드. 숫자의 움직임 값은 바깥 배치가 주어 다른 속도로 흐른다 (패럴랙스).
export function YearCard({
  group,
  numberX,
  numberY,
  className,
}: {
  group: YearGroup;
  numberX?: MotionValue<number>;
  numberY?: MotionValue<number>;
  className?: string;
}) {
  return (
    <article
      data-year-card={group.year}
      aria-labelledby={`year-${group.year}`}
      className={cn("relative pt-16 sm:pt-20", className)}
    >
      <motion.span
        aria-hidden
        style={{ x: numberX, y: numberY }}
        className="pointer-events-none absolute top-0 left-2 font-heading text-[6.5rem] leading-none font-bold text-primary/12 select-none sm:text-[9rem]"
      >
        {group.year}
      </motion.span>
      <div className="group relative overflow-hidden rounded-2xl border border-white/60 bg-canvas/65 p-5 shadow-[0_12px_40px_-12px_rgba(44,29,21,0.25)] backdrop-blur-md transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 sm:p-6">
        <h3 id={`year-${group.year}`} className="font-heading text-heading-3 font-bold text-ink">
          {group.year}
        </h3>
        {group.presidents.length > 0 && (
          <p className="mt-1 text-caption text-taupe">
            회장 · {group.presidents.map((term) => term.name).join(", ")}
          </p>
        )}
        {group.events.length === 0 ? (
          <p className="mt-4 text-body-sm text-mocha">다정이 문을 연 해.</p>
        ) : (
          <ol className="mt-4 flex flex-col gap-4">
            {group.events.map((event) => (
              <li key={`${event.date}-${event.title}`} className="flex flex-col gap-1">
                <span className="flex items-center gap-2 text-caption text-taupe">
                  {formatDate(event.date)}
                  {event.kind === "milestone" && (
                    <span className="rounded-full bg-primary px-2 text-caption-bold text-primary-foreground">
                      주요
                    </span>
                  )}
                </span>
                <span className="font-semibold text-ink">{event.title}</span>
                {event.description && (
                  <span className="text-body-sm text-mocha">{event.description}</span>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </article>
  );
}
