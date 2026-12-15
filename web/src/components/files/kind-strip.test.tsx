import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { KIND_STRIP_STEP, KindStrip } from "./kind-strip";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Give the jsdom strip a size and scroll position, then let it re-measure.
// jsdom 띠에 크기와 스크롤 위치를 주고 다시 재게 한다.
function setScroll(el: HTMLElement, { scrollLeft, clientWidth, scrollWidth }: Record<string, number>) {
  Object.defineProperty(el, "scrollLeft", { configurable: true, value: scrollLeft });
  Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
  fireEvent.scroll(el);
}

function renderStrip() {
  render(
    <KindStrip contentKey="a|b">
      <button type="button">전체 3</button>
      <button type="button">예산 2</button>
    </KindStrip>,
  );
  return screen.getByRole("group", { name: "종류" });
}

// 운하 improve.md (2026-12-15): `<` / `>` arrows on the 자료 kind strip.
// 운하 improve.md (2026-12-15): 자료 종류 띠의 `<` / `>` 화살표.
describe("KindStrip scroll arrows (2026-12-15)", () => {
  it("shows no arrows when every kind fits", () => {
    const strip = renderStrip();
    setScroll(strip, { scrollLeft: 0, clientWidth: 600, scrollWidth: 600 });
    expect(screen.queryByRole("button", { name: "이전 분류 보기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "다음 분류 보기" })).toBeNull();
  });

  it("shows only > at the start and only < at the end", () => {
    const strip = renderStrip();
    setScroll(strip, { scrollLeft: 0, clientWidth: 300, scrollWidth: 800 });
    expect(screen.queryByRole("button", { name: "이전 분류 보기" })).toBeNull();
    expect(screen.getByRole("button", { name: "다음 분류 보기" })).toBeInTheDocument();

    // 499.5 + 300 is within the 1px rounding slack of 800.
    // 499.5 + 300은 800과 1px 반올림 여유 안이다.
    setScroll(strip, { scrollLeft: 499.5, clientWidth: 300, scrollWidth: 800 });
    expect(screen.getByRole("button", { name: "이전 분류 보기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다음 분류 보기" })).toBeNull();
  });

  it("fades the left edge only while scrolled", () => {
    const strip = renderStrip();
    setScroll(strip, { scrollLeft: 0, clientWidth: 300, scrollWidth: 800 });
    expect(strip.className).not.toContain("to_right,transparent");
    setScroll(strip, { scrollLeft: 120, clientWidth: 300, scrollWidth: 800 });
    expect(strip.className).toContain("to_right,transparent");
  });

  it("scrolls by one step each way, without motion when reduced motion is asked", async () => {
    const user = userEvent.setup();
    const strip = renderStrip();
    const scrollBy = vi.fn();
    strip.scrollBy = scrollBy as unknown as HTMLElement["scrollBy"];
    setScroll(strip, { scrollLeft: 120, clientWidth: 300, scrollWidth: 800 });

    await user.click(screen.getByRole("button", { name: "다음 분류 보기" }));
    expect(scrollBy).toHaveBeenLastCalledWith({ left: KIND_STRIP_STEP, behavior: "smooth" });
    expect(KIND_STRIP_STEP).toBe(240);

    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    await user.click(screen.getByRole("button", { name: "이전 분류 보기" }));
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -KIND_STRIP_STEP, behavior: "auto" });
  });
});

describe("KindStrip keyboard focus (2026-12-15)", () => {
  it("hands focus to < when > disappears at the end", () => {
    const strip = renderStrip();
    setScroll(strip, { scrollLeft: 120, clientWidth: 300, scrollWidth: 800 });
    screen.getByRole("button", { name: "다음 분류 보기" }).focus();
    setScroll(strip, { scrollLeft: 500, clientWidth: 300, scrollWidth: 800 });
    expect(screen.queryByRole("button", { name: "다음 분류 보기" })).toBeNull();
    expect(screen.getByRole("button", { name: "이전 분류 보기" })).toHaveFocus();
  });
});
