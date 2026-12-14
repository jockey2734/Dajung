"use client";

import { useEffect, useRef, useState } from "react";
import { motion, type MotionValue } from "motion/react";
import { ChevronDown } from "lucide-react";
import { eventKey, useTimelineView } from "@/components/timeline/timeline-view";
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
  boxed = false,
}: {
  group: YearGroup;
  numberX?: MotionValue<number>;
  numberY?: MotionValue<number>;
  className?: string;
  // Pinned track: the card fits the screen and its event list scrolls inside, with
  // the year and presidents held on top (운하 2026-12-13: busy years were cut off).
  // 고정 트랙: 카드가 화면에 맞고 사건 목록은 안에서 스크롤, 연도·회장 줄은 위에
  // 고정 (운하 2026-12-13: 사건 많은 해가 잘렸다).
  boxed?: boolean;
}) {
  const { majorOnly, highlight } = useTimelineView();
  const events = majorOnly ? group.events.filter((event) => event.kind === "milestone") : group.events;
  const listRef = useRef<HTMLOListElement>(null);
  const more = useMoreBelow(listRef, boxed, events.length);
  return (
    <article
      data-year-card={group.year}
      aria-labelledby={`year-${group.year}`}
      className={cn(
        "relative pt-16 sm:pt-20",
        // Short laptop screens: less room above the card for the big year.
        // 낮은 노트북 화면: 큰 연도 숫자 자리를 줄인다.
        boxed && "flex min-h-0 flex-col [@media(max-height:820px)]:pt-12",
        className,
      )}
    >
      {/* The big editorial year overlaps the card's top edge, drawn in front of it so
          the card never hides its lower half; it is faint and lets clicks through so
          the card text stays readable and usable (운하 2026-12-15).
          큰 연도가 카드 위쪽 가장자리에 겹친다. 카드 앞에 그려 아래 절반이 가려지지
          않게 하고, 옅고 클릭은 통과시켜 카드 글을 읽고 누를 수 있다 (운하 2026-12-15). */}
      <motion.span
        aria-hidden
        style={{ x: numberX, y: numberY }}
        data-year-number=""
        className="pointer-events-none absolute top-0 left-2 z-10 font-heading text-[6.5rem] leading-none font-bold text-primary/15 select-none sm:text-[9rem]"
      >
        {group.year}
      </motion.span>
      <div
        className={cn(
          "group relative overflow-hidden rounded-2xl border border-white/60 bg-canvas/65 p-5 shadow-[0_12px_40px_-12px_rgba(44,29,21,0.25)] backdrop-blur-md transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 sm:p-6",
          boxed && "flex min-h-0 flex-col",
        )}
      >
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
        ) : events.length === 0 ? (
          <p className="mt-4 text-body-sm text-taupe">이해에는 주요 사건이 없어요.</p>
        ) : (
          <div className={cn("relative mt-4", boxed && "flex min-h-0 flex-col")}>
            <ol
              ref={listRef}
              data-event-list
              className={cn(
                "relative flex flex-col gap-1",
                boxed &&
                  "-mx-2 min-h-0 overflow-y-auto overscroll-contain px-2 [scrollbar-color:var(--primary-soft)_transparent] [scrollbar-width:thin]",
              )}
            >
              {events.map((event) => {
                const key = eventKey(event);
                return (
                  <li
                    key={key}
                    data-event-key={key}
                    className={cn(
                      "-mx-2 flex flex-col gap-1 rounded-lg px-2 py-1.5 transition-colors duration-700",
                      highlight === key && "bg-[#F6E7C1] ring-1 ring-[#E3C37A]",
                    )}
                  >
                    <span className="flex items-center gap-2 text-caption text-taupe">
                      {formatDate(event.date)}
                      {event.kind === "milestone" && (
                        <span className="rounded-full bg-primary px-2 text-caption-bold text-primary-foreground">
                          주요
                        </span>
                      )}
                    </span>
                    <span className="font-semibold text-ink">{event.title}</span>
                    {event.description && <span className="text-body-sm text-mocha">{event.description}</span>}
                  </li>
                );
              })}
            </ol>
            {/* More below: a soft fade and a small pill, gone at the bottom.
                아래에 더 있으면 옅은 그러데이션과 작은 알약, 끝에 닿으면 사라진다. */}
            {more && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-16 items-end justify-center bg-gradient-to-t from-canvas/85 via-canvas/45 to-transparent">
                <button
                  type="button"
                  onClick={() => listRef.current?.scrollBy({ top: 160, behavior: "smooth" })}
                  className="pointer-events-auto mb-1 inline-flex items-center gap-1 rounded-full border border-hairline bg-canvas px-2.5 py-0.5 text-caption text-mocha shadow-sm hover:text-ink"
                >
                  <ChevronDown aria-hidden className="size-3.5" />더 보기
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

// True while a boxed list has more below its visible part.
// 상자 안 목록에 아래로 더 남은 게 있는 동안 true.
function useMoreBelow(ref: React.RefObject<HTMLOListElement | null>, boxed: boolean, count: number): boolean {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const list = ref.current;
    if (!boxed || !list) {
      setMore(false);
      return;
    }
    const check = () => setMore(list.scrollHeight - list.scrollTop - list.clientHeight > 4);
    check();
    list.addEventListener("scroll", check, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(check) : null;
    observer?.observe(list);
    return () => {
      list.removeEventListener("scroll", check);
      observer?.disconnect();
    };
  }, [ref, boxed, count]);
  return more;
}
