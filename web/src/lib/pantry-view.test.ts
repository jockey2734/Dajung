import { describe, expect, it } from "vitest";
import { filterPantry, finishOpenPack, isLow, pantryCounts } from "@/lib/pantry-view";

describe("isLow (운하 2026-12-13: last pack only)", () => {
  it("is low when nothing is left or the last pack is at 25% or below", () => {
    expect(isLow({ quantity: 0, remaining_pct: 100 })).toBe(true);
    expect(isLow({ quantity: 1, remaining_pct: 25 })).toBe(true);
    expect(isLow({ quantity: 1, remaining_pct: 0 })).toBe(true);
  });

  it("is not low with more packs behind the open one, or above 25%", () => {
    expect(isLow({ quantity: 3, remaining_pct: 25 })).toBe(false);
    expect(isLow({ quantity: 1, remaining_pct: 50 })).toBe(false);
  });
});

describe("finishOpenPack (다 마심)", () => {
  it("opens the next pack at 100% while packs remain", () => {
    expect(finishOpenPack({ quantity: 3 })).toEqual({ quantity: 2, remaining_pct: 100 });
  });

  it("goes to 0개 after the last pack", () => {
    expect(finishOpenPack({ quantity: 1 })).toEqual({ quantity: 0, remaining_pct: 0 });
    expect(finishOpenPack({ quantity: 0 })).toEqual({ quantity: 0, remaining_pct: 0 });
  });
});

describe("filterPantry and pantryCounts", () => {
  const items = [
    { name: "예시 녹차", kind: "tea" as const, quantity: 1, remaining_pct: 25 as const },
    { name: "Ethiopia 원두", kind: "coffee" as const, quantity: 2, remaining_pct: 50 as const },
    { name: "종이컵", kind: "other" as const, quantity: 0, remaining_pct: 0 as const },
  ];

  it("filters by kind and by name, ignoring spaces and case", () => {
    expect(filterPantry(items, "tea", "").map((i) => i.name)).toEqual(["예시 녹차"]);
    expect(filterPantry(items, "all", "ethiopia원두").map((i) => i.name)).toEqual(["Ethiopia 원두"]);
    expect(filterPantry(items, "coffee", "녹차")).toEqual([]);
    expect(filterPantry(items, "all", "  ")).toHaveLength(3);
  });

  it("counts all items and the low ones", () => {
    expect(pantryCounts(items)).toEqual({ total: 3, low: 2 });
  });
});
