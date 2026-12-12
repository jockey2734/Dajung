import { describe, expect, it } from "vitest";
import { filterInductees, filtersFor, isExternal, cohortLabel } from "@/lib/hall-of-fame";
import type { Inductee } from "@/types/hall-of-fame";

const person = (name: string, category: Inductee["category"]): Inductee => ({
  name,
  monogram: name[0],
  cohort: 10,
  category,
  title: "t",
  summary: "s",
  story: "",
  featured: false,
  achievements: [],
  tributes: [],
  links: [],
});

describe("hall of fame helpers (2026-12-12)", () => {
  const people = [person("가", "culture"), person("나", "operations"), person("다", "culture")];

  it("offers 전체 and only the categories someone is in, in a fixed order", () => {
    expect(filtersFor(people)).toEqual(["all", "operations", "culture"]);
    expect(filtersFor([])).toEqual(["all"]);
  });

  it("filters by category and keeps file order", () => {
    expect(filterInductees(people, "culture").map((p) => p.name)).toEqual(["가", "다"]);
    expect(filterInductees(people, "all")).toHaveLength(3);
  });

  it("writes the 기수 the club's way", () => {
    expect(cohortLabel(6)).toBe("6기");
    expect(cohortLabel(1)).toBe("1기");
  });

  it("opens only https links in a new tab", () => {
    expect(isExternal("https://example.com")).toBe(true);
    expect(isExternal("/history")).toBe(false);
  });
});
