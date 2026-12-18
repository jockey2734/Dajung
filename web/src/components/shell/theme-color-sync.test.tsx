import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

import { ThemeColorSync } from "./theme-color-sync";
import { THEME_COLORS, applyTheme } from "@/lib/theme";

function addMeta(media: string) {
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  meta.media = media;
  meta.content = media.includes("dark") ? THEME_COLORS.dark : THEME_COLORS.light;
  document.head.append(meta);
  return meta;
}

afterEach(() => {
  cleanup();
  document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  document.documentElement.classList.remove("dark");
});

// Address-bar colour follows the page theme (운하 2026-12-18).
// 주소창 색이 페이지 테마를 따른다 (운하 2026-12-18).
describe("ThemeColorSync", () => {
  it("points every theme-color tag at the page theme on load and on a flip", async () => {
    const light = addMeta("(prefers-color-scheme: light)");
    const dark = addMeta("(prefers-color-scheme: dark)");
    document.documentElement.classList.add("dark");
    render(<ThemeColorSync />);
    expect(light.content).toBe(THEME_COLORS.dark);
    expect(dark.content).toBe(THEME_COLORS.dark);

    await act(async () => {
      applyTheme("light", false);
      await Promise.resolve();
    });
    expect(light.content).toBe(THEME_COLORS.light);
    expect(dark.content).toBe(THEME_COLORS.light);
  });
});
