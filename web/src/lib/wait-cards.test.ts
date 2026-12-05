import { describe, expect, it } from "vitest";
import type { PantryItemOut, PantryListResponse } from "@/types/pantry";
import { TEA_FACTS, USAGE_TIPS, buildDeck, formatElapsed, pantryCard } from "./wait-cards";

// Deterministic stand-in for Math.random: walks a fixed sequence.
// Math.random 대신 쓰는 결정적 난수: 고정된 수열을 돈다.
function seq(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

describe("TEA_FACTS", () => {
  it("holds 100 tea and coffee facts, each with a source and short enough for a card", () => {
    expect(TEA_FACTS).toHaveLength(100);
    for (const fact of TEA_FACTS) {
      expect(["tea", "coffee"]).toContain(fact.topic);
      expect(fact.text.trim()).not.toBe("");
      expect(fact.source.trim()).not.toBe("");
      expect(fact.text.length).toBeLessThanOrEqual(120);
    }
    expect(new Set(TEA_FACTS.map((f) => f.text)).size).toBe(TEA_FACTS.length);
  });
});

describe("buildDeck", () => {
  it("leaves out facts still flagged for checking", () => {
    const deck = buildDeck(seq(0.5));
    const flagged = TEA_FACTS.filter((f) => f.check).map((f) => f.text);
    expect(flagged.length).toBeGreaterThan(0);
    for (const text of flagged) {
      expect(deck.map((c) => c.text)).not.toContain(text);
    }
    const shown = TEA_FACTS.filter((f) => !f.check).length;
    expect(deck).toHaveLength(shown + USAGE_TIPS.length);
  });

  it("puts a usage tip after every four facts until the tips run out", () => {
    const deck = buildDeck(seq(0.3, 0.7, 0.1));
    expect(deck.slice(0, 5).map((c) => c.kind === "tip")).toEqual([false, false, false, false, true]);
    expect(deck.slice(5, 10).map((c) => c.kind === "tip")).toEqual([false, false, false, false, true]);
    expect(deck.filter((c) => c.kind === "tip")).toHaveLength(USAGE_TIPS.length);
  });

  it("shuffles with the given random source", () => {
    const a = buildDeck(seq(0.9, 0.2, 0.6)).map((c) => c.text);
    const b = buildDeck(seq(0.1, 0.8, 0.4)).map((c) => c.text);
    expect(a).not.toEqual(b);
    expect([...a].sort()).toEqual([...b].sort());
  });
});

describe("pantryCard", () => {
  const coffee: PantryItemOut = {
    id: "c1",
    name: "예시 원두",
    kind: "coffee",
    remaining_pct: 25,
    capacity_g: 1000,
    quantity: 1,
    estimated_g: 250,
    note: null,
    updated_by: { id: "u1", name: "운영진" },
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
  const res = (items: PantryItemOut[], alert: boolean, total: number): PantryListResponse => ({
    items,
    coffee_alert: { alert, total_estimated_g: total, threshold_g: 500 },
  });

  it("warns when weighed coffee is under the threshold", () => {
    expect(pantryCard(res([coffee], true, 250))).toEqual({
      kind: "pantry",
      text: "커피가 약 250g 남았어요 (기준 500g). 채울 때가 됐어요.",
    });
  });

  it("stays quiet when there is enough coffee, nothing weighed, or no data", () => {
    expect(pantryCard(res([coffee], false, 750))).toBeNull();
    expect(pantryCard(res([{ ...coffee, capacity_g: null, estimated_g: null }], true, 0))).toBeNull();
    expect(pantryCard(res([], true, 0))).toBeNull();
    expect(pantryCard(null)).toBeNull();
  });
});

describe("formatElapsed", () => {
  it("shows seconds, then minutes and seconds", () => {
    expect(formatElapsed(7)).toBe("7초");
    expect(formatElapsed(60)).toBe("1분 0초");
    expect(formatElapsed(125)).toBe("2분 5초");
  });
});
