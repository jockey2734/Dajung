"use client";

import { useState } from "react";
import {
  eventTime,
  formatDate,
  formatTerm,
  percentAt,
  servesIn,
  spreadTimes,
  termSpan,
  type Axis,
} from "@/lib/timeline";
import { cn } from "@/lib/utils";
import type { Timeline } from "@/types/timeline";

interface Tip {
  left: number;
  text: string;
}

// The whole history on one line (2026-12-12): president terms as bars, milestones as
// dots, a tick per year. Hover or focus shows a preview; a click jumps to that year's
// card; the year being read lights up. Phones scroll the graph sideways.
// 연혁 전체를 한 줄에 (2026-12-12): 회장 임기는 막대, 큰 사건은 점, 해마다 눈금.
// 마우스·초점은 미리보기, 클릭은 그해 카드로 이동, 지금 읽는 해가 빛난다. 휴대폰은
// 그래프를 옆으로 밀어 본다.
export function TimelineOverview({
  timeline,
  axis,
  now,
  activeYear,
  onJump,
  compact = false,
}: {
  timeline: Timeline;
  axis: Axis;
  now: number;
  activeYear: number | null;
  onJump: (time: number) => void;
  compact?: boolean;
}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const milestones = timeline.events.filter((event) => event.kind === "milestone");
  const show = (left: number, text: string) => () => setTip({ left, text });
  const hide = () => setTip(null);
  const lit = (start: number, end: number) =>
    activeYear !== null && servesIn(start, end, activeYear);
  const dotTimes = spreadTimes(milestones.map((event) => eventTime(event.date)));

  return (
    <div className={cn("w-full", !compact && "py-10")}>
      {!compact && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-heading-3 font-bold text-ink">한눈에 보기</h2>
          <p className="flex items-center gap-3 text-caption text-taupe">
            <span className="flex items-center gap-1">
              <span aria-hidden className="inline-block h-2 w-5 rounded-full bg-primary/40" />
              회장 임기
            </span>
            <span className="flex items-center gap-1">
              <span aria-hidden className="inline-block size-2.5 rounded-full bg-primary" />
              주요 사건
            </span>
          </p>
        </div>
      )}
      <div className="overflow-x-auto pt-10 pb-2">
        {/* Side margin so the first and last year labels are not cut in half.
            첫·마지막 연도 글자가 반으로 잘리지 않게 양옆 여백. */}
        <div
          className="relative mx-5"
          style={{ minWidth: `${axis.years.length * (compact ? 40 : 56)}px` }}
          onMouseLeave={hide}
        >
          {tip && (
            <div
              role="tooltip"
              className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-caption whitespace-nowrap text-primary-foreground shadow-lg"
              style={{ left: `${Math.min(90, Math.max(10, tip.left))}%` }}
            >
              {tip.text}
            </div>
          )}
          <div className="relative h-7">
            {timeline.presidents.map((term) => {
              const [start, end] = termSpan(term, now);
              const left = percentAt(start, axis);
              const text = `${term.name} · ${formatTerm(term)}`;
              return (
                <button
                  key={`${term.name}-${term.start}`}
                  type="button"
                  aria-label={`회장 ${text}`}
                  onClick={() => onJump(start)}
                  onMouseEnter={show(left, text)}
                  onFocus={show(left, text)}
                  onBlur={hide}
                  className={cn(
                    "absolute top-0 h-6 overflow-hidden rounded-full border px-2 text-left text-caption whitespace-nowrap transition-colors duration-300",
                    lit(start, end)
                      ? "border-primary bg-primary text-primary-foreground shadow-[0_0_12px_var(--primary)]"
                      : "border-primary/30 bg-primary/15 text-mocha hover:bg-primary/25",
                  )}
                  style={{ left: `${left}%`, width: `${percentAt(end, axis) - left}%` }}
                >
                  {term.name}
                </button>
              );
            })}
          </div>
          <div className="relative mt-3 h-6">
            <div aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-hairline-strong" />
            {milestones.map((event, index) => {
              const time = eventTime(event.date);
              const left = percentAt(dotTimes[index], axis);
              const text = `${formatDate(event.date)} · ${event.title}`;
              const on = activeYear === event.year;
              return (
                <button
                  key={`${event.date}-${event.title}`}
                  type="button"
                  aria-label={text}
                  onClick={() => onJump(time)}
                  onMouseEnter={show(left, text)}
                  onFocus={show(left, text)}
                  onBlur={hide}
                  className="absolute top-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center"
                  style={{ left: `${left}%` }}
                >
                  <span
                    className={cn(
                      "block rounded-full bg-primary transition-all duration-300",
                      on
                        ? "size-3.5 shadow-[0_0_0_4px_var(--primary-soft),0_0_14px_var(--primary)]"
                        : "size-2.5 opacity-70 hover:opacity-100",
                    )}
                  />
                </button>
              );
            })}
          </div>
          <div className="relative mt-1 h-5" aria-hidden>
            {axis.years.map((year) => (
              <span
                key={year}
                className={cn(
                  "absolute -translate-x-1/2 text-caption transition-colors",
                  activeYear === year ? "font-bold text-primary" : "text-taupe",
                )}
                style={{ left: `${percentAt(year, axis)}%` }}
              >
                {compact ? `'${String(year).slice(2)}` : year}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
