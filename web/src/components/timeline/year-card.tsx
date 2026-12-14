"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { eventKey, useTimelineView } from "@/components/timeline/timeline-view";
import { formatDate } from "@/lib/timeline";
import { cn } from "@/lib/utils";
import type { YearGroup } from "@/lib/timeline";

// One year of club history (2026-12-12): a glass card listing that year's presidents
// and events, its year as a faint serif watermark in the top-right corner
// (운하 2026-12-15; it used to float above the card and drift).
// 동아리 연혁의 한 해 (2026-12-12): 그해 회장과 사건을 적은 유리 카드. 연도는 오른쪽
// 위 구석의 옅은 명조 워터마크 (운하 2026-12-15. 예전엔 카드 위에 떠서 흘렀다).
export function YearCard({
  group,
  className,
  boxed = false,
}: {
  group: YearGroup;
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
      className={cn("relative", boxed && "flex min-h-0 flex-col", className)}
    >
      <div
        className={cn(
          "group relative overflow-visible rounded-2xl border border-white/60 bg-canvas/65 p-5 shadow-[0_12px_40px_-12px_rgba(44,29,21,0.25)] backdrop-blur-md transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 sm:p-6",
          boxed && "flex min-h-0 flex-col",
          // Card text sits above the watermark (positioned, later in the order).
          // 카드 글은 워터마크 위에 놓인다 (위치 지정, 뒤 순서).
          "[&>*:not([data-year-number])]:relative",
        )}
      >
        {/* The year as an editorial watermark in the top-right corner, faint and
            untouchable; its top quarter peeks above the card edge (운하 2026-12-15).
            오른쪽 위 구석의 편집풍 워터마크 연도. 옅고 클릭을 통과시키며, 위 1/4쯤이
            카드 위로 살짝 나온다 (운하 2026-12-15). */}
        <span
          aria-hidden
          data-year-number=""
          className="pointer-events-none absolute -top-[22px] right-5 font-heading text-[4.5rem] leading-none font-bold text-primary/10 select-none sm:text-[5.25rem]"
        >
          {group.year}
        </span>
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
