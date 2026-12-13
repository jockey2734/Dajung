import { describe, expect, it } from "vitest";
import { makeBurst } from "@/components/hall/confetti-burst";

describe("makeBurst (creator badge celebration, 2026-12-13)", () => {
  it("throws ~28 gold, emerald and warm-white bits, mostly upward, that then fall", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const burst = makeBurst(random);

    expect(burst).toHaveLength(28);
    const palette = ["#F1CD86", "#E0B25B", "#FFF1C9", "#6FC9A4", "#9FE0C4"];
    expect(burst.every((p) => palette.includes(p.color))).toBe(true);
    expect(burst.some((p) => p.color.startsWith("#6F") || p.color.startsWith("#9F"))).toBe(true);
    expect(burst.filter((p) => p.rise < 0).length).toBeGreaterThan(burst.length * 0.75);
    expect(burst.every((p) => p.fall > 0 && p.duration < 1.7)).toBe(true);
    expect(burst.some((p) => p.confetti) && burst.some((p) => !p.confetti)).toBe(true);
  });
});
