"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { eventKey, useTimelineView } from "@/components/timeline/timeline-view";
import { formatDate } from "@/lib/timeline";
import { cn } from "@/lib/utils";
import type { TimelineEvent } from "@/types/timeline";
import type { YearGroup } from "@/lib/timeline";

// Busy years on the pinned track show this many events, the rest behind a toggle
// (운하 2026-12-15).
// 고정 트랙의 바쁜 해는 사건을 이만큼만 보이고 나머지는 토글 뒤에 (운하 2026-12-15).
const FIRST_EVENTS = 3;

// One year of club history (2026-12-12): a glass card listing that year's presidents
// and events, its year as a faint serif watermark peeking out of the right edge
// (운하 2026-12-15; it used to float above the card and drift).
// 동아리 연혁의 한 해 (2026-12-12): 그해 회장과 사건을 적은 유리 카드. 연도는 오른쪽
// 모서리 밖으로 살짝 나온 옅은 명조 워터마크 (운하 2026-12-15. 예전엔 카드 위에 떠서 흘렀다).
export function YearCard({
  group,
  className,
  boxed = false,
  peek = "top",
}: {
  group: YearGroup;
  className?: string;
  // Where the year watermark peeks out: the wide track alternates top and bottom
  // card by card for a zigzag rhythm (운하 improve.md, 2026-12-15); phones keep top.
  // 연도 워터마크가 나오는 쪽: 넓은 트랙은 카드마다 위·아래를 번갈아 지그재그 리듬을
  // 만든다 (운하 improve.md, 2026-12-15). 휴대폰은 위 그대로.
  peek?: "top" | "bottom";
  // Pinned track: the card fits the screen and its event list scrolls inside, with
  // the year and presidents held on top (운하 2026-12-13: busy years were cut off).
  // 고정 트랙: 카드가 화면에 맞고 사건 목록은 안에서 스크롤, 연도·회장 줄은 위에
  // 고정 (운하 2026-12-13: 사건 많은 해가 잘렸다).
  boxed?: boolean;
}) {
  const { majorOnly, highlight } = useTimelineView();
  const events = majorOnly ? group.events.filter((event) => event.kind === "milestone") : group.events;
  const listRef = useRef<HTMLOListElement>(null);
  const [open, setOpen] = useState(false);
  const folds = boxed && events.length > FIRST_EVENTS;
  const shown = folds ? events.slice(0, FIRST_EVENTS) : events;
  const extra = folds ? events.slice(FIRST_EVENTS) : [];
  // A jump from the graph to a folded event opens the card first, then scrolls its
  // list to that event (the jump itself only found the card).
  // 그래프에서 접힌 사건으로 오면 카드를 먼저 펼치고, 목록을 그 사건까지 스크롤한다
  // (점프는 카드까지만 찾았다).
  const wanted = highlight !== null && extra.some((event) => eventKey(event) === highlight);
  if (wanted && !open) setOpen(true);
  // On opening, bring the first newly shown event into view: on short screens the
  // list scrolls inside the card, so the new events would otherwise stay out of sight.
  // 펼치면 새로 보인 첫 사건을 보이게 한다. 낮은 화면에서는 목록이 카드 안에서
  // 스크롤되어, 그러지 않으면 새 사건이 안 보이는 곳에 남는다.
  // It waits for the rows to finish growing (0.3s), or there is nothing to scroll yet.
  // 줄이 다 자란 뒤(0.3초) 움직인다. 그 전엔 아직 스크롤할 길이가 없다.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const list = listRef.current;
      const item =
        highlight !== null
          ? list?.querySelector<HTMLElement>(`[data-event-key="${CSS.escape(highlight)}"]`)
          : (list?.children[FIRST_EVENTS] as HTMLElement | undefined);
      if (list && item) list.scrollTo?.({ top: Math.max(0, item.offsetTop - 8), behavior: "smooth" });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [open, highlight]);
  const more = useMoreBelow(listRef, boxed, events.length + (open ? 1 : 0));
  return (
    <article
      data-year-card={group.year}
      aria-labelledby={`year-${group.year}`}
      className={cn("relative", boxed && "flex min-h-0 flex-col", className)}
    >
      <div
        className={cn(
          // The card's hover lift moves only when motion is allowed (web-design-guidelines review).
          // 카드가 떠오르는 호버는 움직임이 허용될 때만 (web-design-guidelines 검토).
          "group relative overflow-visible rounded-2xl border border-glass-edge bg-canvas/65 p-5 shadow-[0_12px_40px_-12px_rgba(44,29,21,0.25)] backdrop-blur-md motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:hover:-translate-y-1 sm:p-6",
          boxed && "flex min-h-0 flex-col",
          // A bottom watermark reaches 56px into the card, so the card keeps 64px of
          // room under its last event or the fold toggle.
          // 아래 워터마크는 카드 안으로 56px 들어오므로, 마지막 사건이나 접기 토글 아래에
          // 64px을 비워 둔다.
          peek === "bottom" && "pb-16 sm:pb-16",
          // Card text sits above the watermark (positioned, later in the order).
          // 카드 글은 워터마크 위에 놓인다 (위치 지정, 뒤 순서).
          "[&>*:not([data-year-number])]:relative",
        )}
      >
        {/* The year as an editorial watermark at the right edge, faint and untouchable:
            26px above the top or 28px below the bottom. Every card rests at the same
            0.11 opacity; hovering the card brightens its year to 0.22 and lifts it 3px
            (운하 improve.md, 2026-12-15). Reduced motion: no lift, no fade.
            오른쪽 모서리의 편집풍 워터마크 연도. 옅고 클릭을 통과시키며, 위로 26px 또는
            아래로 28px 나온다. 모든 카드가 같은 0.11 불투명도로 쉬고, 카드에 올리면 0.22로
            밝아지며 3px 떠오른다 (운하 improve.md, 2026-12-15). 움직임 줄이기: 이동·전환 없음. */}
        <span
          aria-hidden
          data-year-number={peek}
          className={cn(
            "pointer-events-none absolute right-[18px] font-heading text-[4.5rem] leading-none font-bold text-primary opacity-[0.11] select-none group-hover:opacity-[0.22] motion-safe:transition-[opacity,translate] motion-safe:[transition-duration:300ms,400ms] motion-safe:[transition-timing-function:ease,ease-out] motion-safe:group-hover:-translate-y-[3px] sm:text-[5.25rem]",
            peek === "bottom" ? "-bottom-[28px]" : "-top-[26px]",
          )}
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
              {shown.map((event) => (
                <li key={eventKey(event)} data-event-key={eventKey(event)} className="-mx-2 shrink-0">
                  <EventRow event={event} lit={highlight === eventKey(event)} />
                </li>
              ))}
              <AnimatePresence initial={false}>
                {open &&
                  extra.map((event) => (
                    <motion.li
                      key={eventKey(event)}
                      data-event-key={eventKey(event)}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      className="-mx-2 shrink-0 overflow-hidden"
                    >
                      <EventRow event={event} lit={highlight === eventKey(event)} />
                    </motion.li>
                  ))}
              </AnimatePresence>
            </ol>
            {/* Opened on a short screen, the list may still scroll: a soft fade marks it.
                낮은 화면에서 펼치면 목록이 여전히 스크롤될 수 있어 옅은 그러데이션으로 알린다. */}
            {more && (
              <div
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-x-0 h-12 bg-gradient-to-t from-canvas/85 to-transparent",
                  folds ? "bottom-9" : "bottom-0",
                )}
              />
            )}
            {/* A quiet text toggle, no box (운하 2026-12-15).
                상자 없는 조용한 글자 토글 (운하 2026-12-15). */}
            {folds && (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="mt-2 inline-flex shrink-0 items-center gap-1 self-start rounded-md py-1 text-caption-bold text-mocha/80 transition-colors hover:text-espresso focus-visible:outline-2 focus-visible:outline-ring"
              >
                {open ? "접기" : `사건 ${extra.length}개 더 보기`}
                {open ? (
                  <ChevronUp aria-hidden className="size-3.5" />
                ) : (
                  <ChevronDown aria-hidden className="size-3.5" />
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function EventRow({ event, lit }: { event: TimelineEvent; lit: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-lg px-2 py-1.5 transition-colors duration-700",
        lit && "bg-event-lit ring-1 ring-event-lit-ring ring-inset",
      )}
    >
      <span className="flex items-center gap-2 text-caption text-taupe">
        {formatDate(event.date)}
        {event.kind === "milestone" && (
          <span className="rounded-full bg-primary px-2 text-caption-bold text-primary-foreground">주요</span>
        )}
      </span>
      <span className="font-semibold text-ink">{event.title}</span>
      {event.description && <span className="text-body-sm text-mocha">{event.description}</span>}
    </div>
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
