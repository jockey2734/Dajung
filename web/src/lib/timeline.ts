import type { PresidentTerm, Timeline, TimelineEvent } from "@/types/timeline";

// Pure helpers for the 연혁 page (2026-12-12): where things sit on the overview
// graph and how events group into year cards. Time is a decimal year (2020.5 =
// July 2020); semester 1 runs March–August, semester 2 September–February.
// 연혁 페이지의 순수 함수 (2026-12-12): 요약 그래프 위치와 연도 카드 묶음. 시간은
// 소수 연도(2020.5 = 2020년 7월). 1학기는 3–8월, 2학기는 9–다음 2월.

const SPRING = 2 / 12;
const FALL = 8 / 12;

function semesterParts(semester: string): [number, 1 | 2] {
  const [year, half] = semester.split("-").map(Number);
  return [year, half === 2 ? 2 : 1];
}

export function semesterStart(semester: string): number {
  const [year, half] = semesterParts(semester);
  return year + (half === 1 ? SPRING : FALL);
}

export function semesterEnd(semester: string): number {
  const [year, half] = semesterParts(semester);
  return year + (half === 1 ? FALL : 1 + SPRING);
}

export function yearFraction(now: Date): number {
  return now.getFullYear() + now.getMonth() / 12 + (now.getDate() - 1) / 365;
}

// A year-only date sits mid-year; a month-only date mid-month.
// 연도만 있으면 그해 가운데, 월까지만 있으면 그달 가운데.
export function eventTime(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  if (!month) return year + 0.5;
  if (!day) return year + (month - 0.5) / 12;
  return year + (month - 1) / 12 + (day - 1) / 365;
}

export function termSpan(term: PresidentTerm, now: number): [number, number] {
  const start = semesterStart(term.start);
  return [start, term.end ? semesterEnd(term.end) : Math.max(now, start)];
}

export interface Axis {
  start: number;
  end: number;
  years: number[];
}

// From January of the founding year to now (or the latest thing on the file).
// 창립 연도 1월부터 지금(또는 파일의 가장 늦은 항목)까지.
export function axisFor(timeline: Timeline, now: number): Axis {
  const times = [
    ...timeline.presidents.flatMap((term) => termSpan(term, now)),
    ...timeline.events.map((event) => eventTime(event.date)),
  ];
  const start = timeline.founded ?? Math.floor(Math.min(now, ...times));
  const end = Math.max(now, ...times);
  const years: number[] = [];
  for (let year = start; year <= Math.floor(end); year += 1) years.push(year);
  return { start, end, years };
}

// Percent from the left edge of the graph, clamped to 0–100.
// 그래프 왼쪽 끝에서의 퍼센트, 0–100으로 자른다.
export function percentAt(time: number, axis: Axis): number {
  const span = axis.end - axis.start || 1;
  return Math.min(100, Math.max(0, ((time - axis.start) / span) * 100));
}

export interface YearGroup {
  year: number;
  events: TimelineEvent[];
  presidents: PresidentTerm[];
}

// One card per year that has events; the founding year always gets one.
// 사건이 있는 해마다 카드 하나. 창립 연도는 늘 카드가 있다.
export function groupByYear(timeline: Timeline, now: number): YearGroup[] {
  const years = new Set(timeline.events.map((event) => event.year));
  if (timeline.founded !== null) years.add(timeline.founded);
  return [...years]
    .sort((a, b) => a - b)
    .map((year) => ({
      year,
      events: timeline.events.filter((event) => event.year === year),
      presidents: presidentsIn(timeline.presidents, year, now),
    }));
}

// A term belongs to a year when it overlaps March–December of it: a fall term runs
// into the next February, which must not make it count for the next year too.
// 임기가 그해 3–12월과 겹치면 그해 회장이다. 2학기는 다음 해 2월까지 이어지지만
// 그 때문에 다음 해 회장으로 세면 안 된다.
export function servesIn(start: number, end: number, year: number): boolean {
  return start < year + 1 && end > year + SPRING;
}

export function presidentsIn(presidents: PresidentTerm[], year: number, now: number) {
  return presidents.filter((term) => servesIn(...termSpan(term, now), year));
}

// Same-date dots would sit on top of each other: each repeat moves a little right.
// 같은 날짜의 점은 겹친다 — 반복될 때마다 오른쪽으로 조금씩 민다.
export function spreadTimes(times: number[], step = 0.15): number[] {
  const seen = new Map<number, number>();
  return times.map((time) => {
    const repeats = seen.get(time) ?? 0;
    seen.set(time, repeats + 1);
    return time + repeats * step;
  });
}

// The card for a time: the last year card at or before it, else the first.
// 어떤 시점의 카드: 그 시점 이하의 마지막 연도 카드, 없으면 첫 카드.
export function yearCardFor(groups: YearGroup[], time: number): number | null {
  if (groups.length === 0) return null;
  const year = Math.floor(time);
  const before = groups.filter((group) => group.year <= year);
  return (before.at(-1) ?? groups[0]).year;
}

export function formatDate(date: string): string {
  return date.replaceAll("-", ".");
}

export function formatTerm(term: PresidentTerm): string {
  const label = (semester: string) => semester.replace("-", "년 ") + "학기";
  return `${label(term.start)} – ${term.end ? label(term.end) : "지금"}`;
}

// Horizontal scroll that centres a point of a sideways-scrolling graph, clamped to
// the scrollable range. offset is where the graph starts inside the scroller.
// 옆으로 스크롤하는 그래프에서 한 지점을 가운데에 두는 가로 스크롤 값, 스크롤 범위로
// 자른다. offset은 스크롤 영역 안에서 그래프가 시작하는 위치.
export function centreScroll(
  percent: number,
  graph: { offset: number; width: number },
  scroller: { clientWidth: number; scrollWidth: number },
): number {
  const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
  const point = graph.offset + (percent / 100) * graph.width;
  return Math.min(max, Math.max(0, point - scroller.clientWidth / 2));
}
