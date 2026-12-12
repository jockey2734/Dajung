import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RemainingGauge } from "./pantry-bits";

afterEach(() => cleanup());

function filled(pct: 0 | 25 | 50 | 75 | 100): string[] {
  render(<RemainingGauge pct={pct} name="예시" />);
  const steps = screen.getByRole("img", { name: `남은 양 ${pct}%` }).querySelectorAll("span");
  return [...steps].map((step) => step.className);
}

describe("RemainingGauge colour (운하 2026-12-13)", () => {
  it("turns the filled step amber when the open pack is at 25% or below", () => {
    const steps = filled(25);
    expect(steps[0]).toContain("bg-[#D97706]");
    expect(steps.slice(1).every((c) => c.includes("bg-muted-token"))).toBe(true);
  });

  it("stays the page colour above 25%", () => {
    const steps = filled(50);
    expect(steps.slice(0, 2).every((c) => c.includes("bg-primary") && !c.includes("#D97706"))).toBe(true);
  });
});
