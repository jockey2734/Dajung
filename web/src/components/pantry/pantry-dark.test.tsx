import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import type { PantryItemOut } from "@/types/pantry";
import { LowTag, kindTint } from "./pantry-bits";
import { PantryShelf } from "./pantry-shelf";
import { PantryToolbar } from "./pantry-toolbar";

afterEach(cleanup);

// Dark 찻장 (운하 brief, 2026-12-16): every colour on the page reads a token with a light
// and a dark value, so the labels, pills and shelf follow the theme without dark: classes.
// 다크 찻장 (운하 브리프, 2026-12-16): 페이지의 모든 색이 밝은 값과 어두운 값을 가진 토큰을
// 읽어서 라벨·알약·선반이 dark: 클래스 없이 테마를 따른다.

function item(overrides: Partial<PantryItemOut>): PantryItemOut {
  return {
    id: "1",
    name: "대홍포",
    kind: "tea",
    remaining_pct: 25,
    capacity_g: 100,
    quantity: 1,
    estimated_g: 25,
    note: null,
    updated_by: { id: "u", name: "테스트" },
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:00Z",
    ...overrides,
  };
}

describe("dark 찻장 tokens (2026-12-16)", () => {
  it("draws the label as a label-paper card with a token edge and amber-ink low readout", () => {
    render(<PantryShelf items={[item({})]} canEdit={false} onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    const label = document.querySelector("[data-tin-label]");
    expect(label).toHaveClass("bg-label-paper");
    expect(label?.className).toContain("var(--color-label-edge)");
    expect(screen.getByText("25%")).toHaveClass("text-amber-ink");
    expect(document.querySelector("[data-low] > span[aria-hidden]")).toHaveClass("bg-amber-dot");
    // The compartments' top light is the shelf-glow token, dimmed in dark mode.
    // 칸 위의 빛은 shelf-glow 토큰이라 다크 모드에서 낮아진다.
    expect(document.querySelector("ul[aria-label='찻장'] > li")?.className).toContain("var(--color-shelf-glow)");
  });

  it("paints the 부족 pill and tag with the amber tokens", () => {
    const props = { kind: "all" as const, onKind: vi.fn(), query: "", onQuery: vi.fn(), onLowOnly: vi.fn() };
    const { rerender } = render(<PantryToolbar counts={{ total: 3, low: 1 }} lowOnly={false} {...props} />);
    expect(screen.getByRole("button", { name: "부족 1" })).toHaveClass("bg-amber-soft", "text-amber-ink");
    rerender(<PantryToolbar counts={{ total: 3, low: 1 }} lowOnly {...props} />);
    expect(screen.getByRole("button", { name: "부족 1" })).toHaveClass("bg-amber-ink", "text-on-amber");
    cleanup();
    render(<LowTag />);
    expect(screen.getByText("부족")).toHaveClass("bg-amber-soft", "text-amber-ink");
    expect(kindTint("coffee")).toBe("bg-coffee-soft text-espresso");
  });

  it("leaves no raw hex colour in the pantry's UI files", () => {
    const files = ["pantry-vessels.tsx", "pantry-toolbar.tsx", "pantry-bits.tsx", "pantry-shelf.tsx", "coffee-alert-banner.tsx"];
    for (const file of files) {
      const source = readFileSync(join(__dirname, file), "utf8");
      expect(source, file).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
      expect(source, file).not.toMatch(/\b(bg|text|border)-white\b(?!\/)/);
    }
  });
});
