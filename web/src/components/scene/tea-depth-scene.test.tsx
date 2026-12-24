import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { PavilionRoof, TeaDepthScene, isTextField } from "./tea-depth-scene";

// motion caches the reduced-motion answer from the first render, so tests set it here.
// motion은 첫 렌더의 동작 줄이기 값을 캐시하므로 테스트는 여기서 정한다.
let reducedMotion = false;
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => reducedMotion,
}));

// matchMedia answering the given queries as matching; others do not.
// 주어진 쿼리만 맞다고 답하는 matchMedia.
function media(matching: string[]) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: matching.some((m) => query.includes(m)),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  reducedMotion = false;
});

describe("TeaDepthScene", () => {
  it("is decorative: hidden from screen readers and clicks", () => {
    media([]);
    const { container } = render(<TeaDepthScene />);
    const scene = container.querySelector("[data-tea-scene]");
    expect(scene).toHaveAttribute("aria-hidden");
    expect(scene).toHaveClass("pointer-events-none");
  });

  it("stands the two 주련 columns vertically", () => {
    media([]);
    const { container } = render(<TeaDepthScene />);
    const couplets = [...container.querySelectorAll("[data-couplet]")];
    expect(couplets.map((c) => c.textContent)).toEqual(["茶正", "多情"]);
    expect(couplets[0]).toHaveClass("[writing-mode:vertical-rl]", "text-scene-hanja");
  });

  it("draws four leaves, and no steam behind the card", () => {
    media([]);
    const { container } = render(<TeaDepthScene />);
    expect(container.querySelector("[data-steam]")).toBeNull();
    expect(container.querySelectorAll("[data-leaf]")).toHaveLength(4);
  });

  it("stays still on touch screens", () => {
    media([]);
    const { container } = render(<TeaDepthScene />);
    expect(container.querySelector("[data-tea-scene-tilt]")?.getAttribute("style") ?? "").not.toMatch(
      /rotate/,
    );
  });

  it("stays still with reduced motion, even with a mouse", () => {
    media(["pointer: fine"]);
    reducedMotion = true;
    const { container } = render(<TeaDepthScene />);
    expect(container.querySelector("[data-tea-scene-tilt]")?.getAttribute("style") ?? "").not.toMatch(
      /rotate/,
    );
  });
});

// The pavilion roof behind the sign-in card (운하 brief, 2026-12-25).
// 로그인 카드 뒤 정자 지붕 (운하 브리프, 2026-12-25).
describe("PavilionRoof", () => {
  it("is decorative: hidden from screen readers and clicks, under the card", () => {
    const { container } = render(<PavilionRoof className="hidden md:block" />);
    const roof = container.querySelector("[data-pavilion-roof]");
    expect(roof).toHaveAttribute("aria-hidden");
    expect(roof).toHaveClass("pointer-events-none", "-z-10", "hidden", "md:block");
  });

  it("hangs from the box around the card, not from the top of the page", () => {
    const { container } = render(<PavilionRoof />);
    const roof = container.querySelector("[data-pavilion-roof]");
    expect(roof).toHaveClass("absolute", "bottom-[calc(100%-var(--roof-h)*0.0878)]", "w-screen");
    expect(roof?.getAttribute("class")).not.toMatch(/(^| )(top-|inset-)/);
  });

  it("is drawn flatter in short windows, where little room is left above the card", () => {
    const { container } = render(<PavilionRoof />);
    expect(container.querySelector("[data-pavilion-roof]")).toHaveClass(
      "h-(--roof-h)",
      "[--roof-h:168px]",
      "[@media(min-height:880px)]:[--roof-h:262px]",
    );
  });

  it("draws the roof and seventeen tile lines in theme colours", () => {
    const { container } = render(<PavilionRoof />);
    const [roof, tiles] = [...container.querySelectorAll("[data-pavilion-roof] path")];
    expect(roof).toHaveClass("fill-scene-roof");
    expect(tiles).toHaveClass("stroke-scene-tile");
    const lines = tiles.getAttribute("d") ?? "";
    expect(lines.match(/M/g)).toHaveLength(17);
    // Whole numbers only, so the server and every browser write the same path.
    // 정수만 써서 서버와 모든 브라우저가 같은 경로를 만든다.
    expect(lines).not.toContain(".");
  });
});

describe("isTextField", () => {
  it("counts inputs, text areas and selects, not buttons", () => {
    expect(isTextField(document.createElement("input"))).toBe(true);
    expect(isTextField(document.createElement("textarea"))).toBe(true);
    expect(isTextField(document.createElement("select"))).toBe(true);
    expect(isTextField(document.createElement("button"))).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});
