import { describe, expect, it } from "vitest";
import {
  axisFor,
  centreScroll,
  eventTime,
  formatDate,
  formatTerm,
  groupByYear,
  percentAt,
  semesterEnd,
  semesterStart,
  servesIn,
  spreadTimes,
  termSpan,
  yearCardFor,
} from "@/lib/timeline";
import type { Timeline } from "@/types/timeline";

const timeline: Timeline = {
  founded: 2015,
  presidents: [
    { name: "회장 A", start: "2015-1", end: "2016-2" },
    { name: "회장 B", start: "2017-1", end: null },
  ],
  events: [
    { date: "2015", year: 2015, title: "창립", kind: "milestone", description: "" },
    { date: "2020-10-28", year: 2020, title: "승격", kind: "milestone", description: "" },
    { date: "2020-03", year: 2020, title: "개강", kind: "activity", description: "" },
  ],
};

describe("timeline helpers (연혁, 2026-12-12)", () => {
  it("places semesters: spring from March, fall from September to February", () => {
    expect(semesterStart("2019-1")).toBeCloseTo(2019 + 2 / 12);
    expect(semesterEnd("2019-1")).toBeCloseTo(2019 + 8 / 12);
    expect(semesterEnd("2019-2")).toBeCloseTo(2020 + 2 / 12);
  });

  it("places dates as precisely as they are known", () => {
    expect(eventTime("2015")).toBe(2015.5);
    expect(eventTime("2020-10")).toBeCloseTo(2020 + 9.5 / 12);
    expect(eventTime("2020-10-01")).toBeCloseTo(2020 + 9 / 12);
  });

  it("runs a current term up to now", () => {
    expect(termSpan(timeline.presidents[1], 2026.9)[1]).toBe(2026.9);
  });

  it("spans the axis from the founding year to now", () => {
    const axis = axisFor(timeline, 2026.9);
    expect(axis.start).toBe(2015);
    expect(axis.end).toBe(2026.9);
    expect(axis.years).toEqual([
      2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026,
    ]);
    expect(percentAt(2015, axis)).toBe(0);
    expect(percentAt(2026.9, axis)).toBe(100);
    expect(percentAt(3000, axis)).toBe(100);
  });

  it("groups events into year cards with that year's presidents", () => {
    const groups = groupByYear(timeline, 2026.9);
    expect(groups.map((g) => g.year)).toEqual([2015, 2020]);
    expect(groups[1].events.map((e) => e.title)).toEqual(["승격", "개강"]);
    expect(groups[0].presidents.map((p) => p.name)).toEqual(["회장 A"]);
    expect(groups[1].presidents.map((p) => p.name)).toEqual(["회장 B"]);
  });

  it("does not count a fall term's January–February as the next year", () => {
    const fall = { name: "회장 C", start: "2019-2", end: "2019-2" };
    const groups = groupByYear(
      { ...timeline, presidents: [fall], events: timeline.events },
      2026.9,
    );
    expect(groups.find((g) => g.year === 2020)?.presidents).toEqual([]);
    expect(servesIn(semesterStart("2019-2"), semesterEnd("2019-2"), 2019)).toBe(true);
    expect(servesIn(semesterStart("2019-2"), semesterEnd("2019-2"), 2020)).toBe(false);
  });

  it("moves repeated same-date dots apart", () => {
    expect(spreadTimes([2024.5, 2020, 2024.5, 2024.5])).toEqual([2024.5, 2020, 2024.65, 2024.8]);
  });

  it("maps a time to the year card at or before it", () => {
    const groups = groupByYear(timeline, 2026.9);
    expect(yearCardFor(groups, 2017.3)).toBe(2015);
    expect(yearCardFor(groups, 2024)).toBe(2020);
    expect(yearCardFor(groups, 2010)).toBe(2015);
    expect(yearCardFor([], 2020)).toBeNull();
  });

  it("centres a graph point in a sideways scroller, within its range", () => {
    const scroller = { clientWidth: 300, scrollWidth: 800 };
    const graph = { offset: 32, width: 736 };
    expect(centreScroll(50, graph, scroller)).toBe(32 + 368 - 150);
    expect(centreScroll(0, graph, scroller)).toBe(0);
    expect(centreScroll(100, graph, scroller)).toBe(500);
  });

  it("formats dates and terms in Korean", () => {
    expect(formatDate("2020-10-28")).toBe("2020.10.28");
    expect(formatTerm(timeline.presidents[0])).toBe("2015년 1학기 – 2016년 2학기");
    expect(formatTerm(timeline.presidents[1])).toBe("2017년 1학기 – 지금");
  });
});
