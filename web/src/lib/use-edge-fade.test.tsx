import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { edgeFadeClass, useEdgeFade } from "./use-edge-fade";

describe("edgeFadeClass", () => {
  it("fades only the edges that still hide content", () => {
    expect(edgeFadeClass({ left: false, right: false })).toBe("");
    expect(edgeFadeClass({ left: false, right: true })).toContain("to_right,black_calc(100%-2.5rem),transparent");
    expect(edgeFadeClass({ left: true, right: false })).toContain("to_right,transparent,black_2.5rem)");
    expect(edgeFadeClass({ left: true, right: true })).toContain("transparent,black_2.5rem,black_calc(100%-2.5rem),transparent");
  });
});

function Row() {
  const { ref, onScroll, fadeClass } = useEdgeFade<HTMLDivElement>();
  return <div ref={ref} onScroll={onScroll} data-testid="row" className={fadeClass} />;
}

// jsdom has no layout, so the sizes are set by hand.
// jsdom에는 배치가 없어 크기를 손으로 정한다.
function size(el: HTMLElement, { scrollLeft = 0, clientWidth = 300, scrollWidth = 300 }) {
  Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
  el.scrollLeft = scrollLeft;
}

describe("useEdgeFade", () => {
  it("adds the right fade when the row overflows and moves it as the row scrolls", () => {
    render(<Row />);
    const row = screen.getByTestId("row");
    expect(row.className).toBe("");

    size(row, { scrollWidth: 600 });
    act(() => window.dispatchEvent(new Event("resize")));
    expect(row.className).toContain("black_calc(100%-2.5rem),transparent");
    expect(row.className).not.toContain("transparent,black_2.5rem");

    size(row, { scrollLeft: 150, scrollWidth: 600 });
    act(() => row.dispatchEvent(new Event("scroll")));
    expect(row.className).toContain("transparent,black_2.5rem,black_calc");

    size(row, { scrollLeft: 300, scrollWidth: 600 });
    act(() => row.dispatchEvent(new Event("scroll")));
    expect(row.className).toContain("to_right,transparent,black_2.5rem)");
  });
});
