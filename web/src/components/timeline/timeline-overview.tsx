"use client";

import { useEffect, useRef, useState } from "react";
import {
  centreScroll,
  eventTime,
  formatDate,
  formatTerm,
  percentAt,
  servesIn,
  spreadTimes,
  termSpan,
  type Axis,
} from "@/lib/timeline";
import { eventKey } from "@/components/timeline/timeline-view";
import { cn } from "@/lib/utils";
import { useEdgeFade } from "@/lib/use-edge-fade";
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
  majorOnly,
  onMajorOnly,
}: {
  timeline: Timeline;
  axis: Axis;
  now: number;
  activeYear: number | null;
  // A dot also passes its event, so the card can scroll to it and flash it.
  // 점은 사건도 넘겨, 카드가 그 사건으로 스크롤하고 반짝이게 한다.
  onJump: (time: number, event?: string) => void;
  compact?: boolean;
  majorOnly?: boolean;
  onMajorOnly?: (on: boolean) => void;
}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const milestones = timeline.events.filter((event) => event.kind === "milestone");
  const show = (left: number, text: string) => () => setTip({ left, text });
  const hide = () => setTip(null);
  const lit = (start: number, end: number) =>
    activeYear !== null && servesIn(start, end, activeYear);
  const dotTimes = spreadTimes(milestones.map((event) => eventTime(event.date)));
  const scrollerRef = useRef<HTMLDivElement>(null);
  // Fade the edge that still hides content, so a cut pill reads as "swipe for more" (운하 2026-12-23).
  // 아직 숨은 내용이 있는 끝을 흐려, 잘린 알약이 "밀면 더 있음"으로 읽히게 한다 (운하 2026-12-23).
  const railFade = useEdgeFade(scrollerRef);
  const graphRef = useRef<HTMLDivElement>(null);

  // Phones: the graph is wider than the screen. Open it at the latest years, where
  // the names are; once the visitor scrolls the page, keep the year being read in
  // the middle. Wide screens fit the whole graph, so nothing moves.
  // 휴대폰: 그래프가 화면보다 넓다. 이름이 있는 최근 쪽에서 열고, 방문자가 페이지를
  // 스크롤하면 지금 읽는 해를 가운데에 둔다. 넓은 화면은 그래프가 다 들어가 움직이지 않는다.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollLeft = scroller.scrollWidth;
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const graph = graphRef.current;
    if (!scroller || !graph || activeYear === null || window.scrollY === 0) return;
    if (scroller.scrollWidth <= scroller.clientWidth) return;
    const left = centreScroll(
      percentAt(activeYear + 0.5, axis),
      { offset: graph.offsetLeft, width: graph.offsetWidth },
      scroller,
    );
    scroller.scrollTo?.({ left, behavior: "smooth" });
  }, [activeYear, axis]);

  return (
    <div className={cn("w-full", !compact && "py-10 [@media(max-height:820px)]:py-4")}>
      {!compact && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-heading-3 font-bold text-ink">한눈에 보기</h2>
          <div className="flex flex-wrap items-center gap-3 text-caption text-taupe">
            <span className="flex items-center gap-1">
              <span aria-hidden className="inline-block h-2 w-5 rounded-full bg-primary/30" />
              회장 임기
            </span>
            <span className="flex items-center gap-1">
              <span aria-hidden className="inline-block size-2.5 rounded-full bg-primary" />
              주요 사건
            </span>
            {onMajorOnly && (
              // 주요 사건만 보기 (운하 2026-12-13): cards keep only milestones.
              // 주요 사건만 보기 (운하 2026-12-13): 카드에 큰 사건만 남긴다.
              <button
                type="button"
                role="switch"
                aria-checked={majorOnly ?? false}
                onClick={() => onMajorOnly(!majorOnly)}
                className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-canvas px-2.5 py-1 text-caption text-mocha transition-colors hover:text-ink"
              >
                <span
                  aria-hidden
                  className={cn(
                    "relative h-3.5 w-6 rounded-full transition-colors",
                    majorOnly ? "bg-primary" : "bg-hairline-strong",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-0.5 size-2.5 rounded-full bg-canvas transition-all",
                      majorOnly ? "left-3" : "left-0.5",
                    )}
                  />
                </span>
                주요 사건만 보기
              </button>
            )}
          </div>
        </div>
      )}
      <div ref={scrollerRef} onScroll={railFade.onScroll} className={cn("overflow-x-auto pt-10 pb-2", railFade.fadeClass)}>
        {/* Side margin so the first and last year labels, and a name above a bar at
            either end, are not cut in half.
            첫·마지막 연도 글자와 양 끝 막대 위 이름이 반으로 잘리지 않게 양옆 여백. */}
        <div
          ref={graphRef}
          className="relative mx-8"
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
          {/* Thin term bars with each name on a leader line above it (2026-12-12): a
              one-semester bar is narrower than a name, so names no longer sit inside.
              Line heights alternate so neighbouring names never collide.
              얇은 임기 막대 위에 이끔선으로 이름을 단다 (2026-12-12): 한 학기 막대는
              이름보다 좁아 이름을 막대 안에 두지 않는다. 이웃 이름이 겹치지 않게 선
              높이를 번갈아 바꾼다. */}
          <div className="relative h-16">
            {timeline.presidents.map((term, index) => {
              const [start, end] = termSpan(term, now);
              const left = percentAt(start, axis);
              const width = percentAt(end, axis) - left;
              const on = lit(start, end);
              const lineHeight = index % 2 === 0 ? 16 : 36;
              return (
                <button
                  key={`${term.name}-${term.start}`}
                  type="button"
                  data-level={index % 2}
                  aria-label={`회장 ${term.name} · ${formatTerm(term)}`}
                  aria-current={on ? "true" : undefined}
                  onClick={() => onJump(start)}
                  onMouseEnter={show(left + width / 2, formatTerm(term))}
                  onFocus={show(left + width / 2, formatTerm(term))}
                  onBlur={hide}
                  className="group absolute top-0 h-full focus-visible:outline-none"
                  style={{ left: `${left}%`, width: `${width}%` }}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "absolute inset-x-px bottom-0 h-2 rounded-full transition-colors duration-300",
                      on ? "bg-ink" : "bg-primary/30 group-hover:bg-ink group-focus-visible:bg-ink",
                    )}
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "absolute bottom-2 left-1/2 w-px transition-colors duration-300",
                      on ? "bg-ink" : "bg-hairline-strong group-hover:bg-ink group-focus-visible:bg-ink",
                    )}
                    style={{ height: `${lineHeight}px` }}
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-1/2 -translate-x-1/2 text-caption leading-4 whitespace-nowrap transition-colors duration-300",
                      on
                        ? "font-bold text-ink"
                        : "text-taupe group-hover:text-ink group-focus-visible:text-ink",
                    )}
                    style={{ bottom: `${8 + lineHeight}px` }}
                  >
                    {term.name}
                  </span>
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
                  onClick={() => onJump(time, eventKey(event))}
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
