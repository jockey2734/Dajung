import { describe, expect, it } from "vitest";
import { makeShower } from "@/components/hall/meteor-shower";

describe("makeShower (mascot meteor shower, 2026-12-13)", () => {
  it("sends 10–14 mascots from the top right toward the bottom left", () => {
    let seed = 11;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let run = 0; run < 20; run++) {
      const shower = makeShower(1440, 900, random);
      expect(shower.length).toBeGreaterThanOrEqual(10);
      expect(shower.length).toBeLessThanOrEqual(14);
      for (const m of shower) {
        expect(m.size).toBeGreaterThanOrEqual(24);
        expect(m.size).toBeLessThanOrEqual(48);
        expect(m.tx).toBeLessThan(0);
        expect(m.ty).toBeGreaterThan(0);
        // Starts right of the left third and no lower than the upper part of the screen.
        // 왼쪽 1/3보다 오른쪽, 화면 윗부분 아래로는 시작하지 않는다.
        expect(m.left).toBeGreaterThanOrEqual(1440 * 0.3);
        expect(m.top).toBeLessThanOrEqual(900 * 0.15);
        // The tail points back up the path: up and to the right.
        // 꼬리는 지나온 길 쪽: 오른쪽 위.
        expect(m.tail).toBeLessThan(0);
        expect(m.delay + m.duration).toBeLessThan(2.6);
      }
    }
  });
});
