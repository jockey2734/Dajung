"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { EmptyState } from "@/components/shell/empty-state";
import { TimelineHero } from "@/components/timeline/timeline-hero";
import { TimelineOverview } from "@/components/timeline/timeline-overview";
import { TimelineStack } from "@/components/timeline/timeline-stack";
import { TimelineTrack } from "@/components/timeline/timeline-track";
import { TimelineViewContext } from "@/components/timeline/timeline-view";
import { axisFor, groupByYear, yearCardFor, yearFraction } from "@/lib/timeline";
import { useMediaQuery } from "@/lib/use-media-query";
import { useTimeline } from "@/lib/use-timeline";

// The 연혁 page (2026-12-12, spec option B): data from the server's hand-edited
// timeline file. Wide screens get the pinned sideways track with the overview graph
// on top; phones and reduced motion get the vertical stack under the graph.
// 연혁 페이지 (2026-12-12, 설계 B안): 서버에서 손으로 고치는 타임라인 파일을 읽는다.
// 넓은 화면은 요약 그래프 아래 고정 가로 트랙, 휴대폰과 움직임 줄이기는 그래프 아래
// 세로 카드.
export function TimelineClient() {
  const { timeline, error, loading } = useTimeline();
  const wide = useMediaQuery("(min-width: 768px)");
  // Our own query, not motion's useReducedMotion: that one is read once per page load.
  // motion의 useReducedMotion이 아닌 자체 쿼리 — 그쪽은 페이지당 한 번만 읽는다.
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [now] = useState(() => yearFraction(new Date()));
  const [activeYear, setActiveYear] = useState<number | null>(null);
  // 주요 사건만 보기, and the event just picked on the graph (운하 2026-12-13).
  // 주요 사건만 보기와 그래프에서 방금 고른 사건 (운하 2026-12-13).
  const [majorOnly, setMajorOnly] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const sideways = wide && !still;

  const groups = useMemo(() => (timeline ? groupByYear(timeline, now) : []), [timeline, now]);
  const axis = useMemo(() => (timeline ? axisFor(timeline, now) : null), [timeline, now]);

  // The year card nearest the middle of the screen is the one being read.
  // 화면 가운데에 가장 가까운 연도 카드가 지금 읽는 해다.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const cards = rootRef.current?.querySelectorAll<HTMLElement>("[data-year-card]") ?? [];
      let best: { year: number; distance: number } | null = null;
      for (const card of cards) {
        const box = card.getBoundingClientRect();
        const distance = sideways
          ? Math.abs(box.left + box.width / 2 - window.innerWidth / 2)
          : Math.abs(box.top + box.height / 2 - window.innerHeight / 2);
        if (!best || distance < best.distance) {
          best = { year: Number(card.dataset.yearCard), distance };
        }
      }
      if (best) setActiveYear(best.year);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sideways, groups]);

  const jump = useCallback(
    (time: number, event?: string) => {
      const year = yearCardFor(groups, time);
      const card = rootRef.current?.querySelector<HTMLElement>(`[data-year-card="${year}"]`);
      if (!card) return;
      const behavior = still ? "auto" : "smooth";
      const item = event
        ? card.querySelector<HTMLElement>(`[data-event-key="${CSS.escape(event)}"]`)
        : null;
      if (event) {
        setHighlight(event);
        window.setTimeout(() => setHighlight((current) => (current === event ? null : current)), 1800);
      }
      const section = sectionRef.current;
      const track = trackRef.current;
      if (sideways && section && track) {
        // One pixel of scroll slides the track one pixel, so scroll to the card's offset.
        // 스크롤 1px이 트랙을 1px 옮기므로 카드 위치만큼 스크롤한다.
        const panel = card.parentElement ?? card;
        const shift = Math.max(0, track.scrollWidth - window.innerWidth);
        const wanted = panel.offsetLeft + panel.offsetWidth / 2 - window.innerWidth / 2;
        const top = section.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top + Math.min(shift, Math.max(0, wanted)), behavior });
        // Inside a boxed card, scroll only its list (not the window) to the event.
        // 상자 카드 안에서는 창이 아니라 목록만 그 사건으로 스크롤한다.
        const list = item?.closest<HTMLElement>("[data-event-list]");
        if (item && list) list.scrollTo?.({ top: Math.max(0, item.offsetTop - 8), behavior });
      } else {
        (item ?? card).scrollIntoView({ behavior, block: "center" });
      }
    },
    [groups, sideways, still],
  );

  const goYear = useCallback((year: number) => jump(year + 0.01), [jump]);

  // ← / → step between years on the pinned track; typing and form fields keep their keys.
  // 고정 트랙에서 ←/→로 해를 넘긴다. 글 입력·폼 칸은 키를 그대로 쓴다.
  useEffect(() => {
    if (!sideways) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      const index = groups.findIndex((group) => group.year === activeYear);
      const next = groups[index + (event.key === "ArrowRight" ? 1 : -1)];
      if (index < 0 || !next) return;
      event.preventDefault();
      goYear(next.year);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sideways, groups, activeYear, goYear]);

  if (loading) {
    return <p className="p-8 text-center text-taupe">불러오는 중…</p>;
  }
  if (error || !timeline || !axis) {
    return (
      <p role="alert" className="p-8 text-center text-semantic-error">
        {error ?? "연혁을 불러오지 못했습니다."}
      </p>
    );
  }
  if (groups.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title="아직 연혁이 없습니다"
          hint="운영진이 연혁을 적으면 여기에 나타납니다."
        />
      </div>
    );
  }

  const overview = (
    <TimelineOverview
      timeline={timeline}
      axis={axis}
      now={now}
      activeYear={activeYear}
      onJump={jump}
      majorOnly={majorOnly}
      onMajorOnly={setMajorOnly}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
    <TimelineViewContext.Provider value={{ majorOnly, highlight }}>
    <div ref={rootRef} className="relative">
      <TimelineHero founded={timeline.founded} still={still} />
      {sideways ? (
        <TimelineTrack
          groups={groups}
          header={overview}
          sectionRef={sectionRef}
          trackRef={trackRef}
          activeYear={activeYear}
          onYear={goYear}
        />
      ) : (
        <>
          <div className="mx-auto w-full max-w-xl px-4">{overview}</div>
          <TimelineStack groups={groups} activeYear={activeYear} still={still} />
        </>
      )}
    </div>
    </TimelineViewContext.Provider>
    </MotionConfig>
  );
}
