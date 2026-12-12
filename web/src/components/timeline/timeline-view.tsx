"use client";

import { createContext, useContext } from "react";
import type { TimelineEvent } from "@/types/timeline";

// What every year card needs to know about the page (2026-12-13): whether only
// 주요 events show, and which event was just picked on the graph (gold flash).
// 모든 연도 카드가 알아야 할 페이지 상태 (2026-12-13): 주요 사건만 보는지, 그래프에서
// 방금 고른 사건이 무엇인지 (금빛 반짝임).
export interface TimelineView {
  majorOnly: boolean;
  highlight: string | null;
}

export const TimelineViewContext = createContext<TimelineView>({ majorOnly: false, highlight: null });

export function useTimelineView(): TimelineView {
  return useContext(TimelineViewContext);
}

export function eventKey(event: Pick<TimelineEvent, "date" | "title">): string {
  return `${event.date}-${event.title}`;
}
