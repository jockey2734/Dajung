import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { AuthCard } from "./auth-card";

const css = readFileSync(join(__dirname, "../../app/globals.css"), "utf8");

// The value of a colour token in the light theme or in the .dark block.
// 밝은 테마나 .dark 블록에서 색 토큰의 값.
function token(name: string, theme: "light" | "dark"): string {
  const values = [...css.matchAll(new RegExp(`--color-${name}: (#[0-9a-f]{6});`, "gi"))].map((m) => m[1]);
  return theme === "dark" ? values[values.length - 1] : values[0];
}

// WCAG contrast ratio of two hex colours.
// 두 색의 WCAG 명도 대비.
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// 茶亭 signboard and roof (운하 brief, 2026-12-25).
// 茶亭 현판과 지붕 (운하 브리프, 2026-12-25).
describe("AuthCard pavilion", () => {
  it("hangs the 茶亭 signboard on the card's top edge at every width", () => {
    const { container } = render(<AuthCard>폼</AuthCard>);
    const board = container.querySelector("[data-signboard]");
    expect(board).toHaveClass("absolute", "top-0", "-translate-y-1/2", "bg-sign-wood");
    // Phones too: nothing hides it below a breakpoint.
    // 휴대폰에서도: 좁은 화면에서 숨기는 클래스가 없다.
    expect(board?.className).not.toMatch(/hidden|:block/);
    // Its box is exactly the card's box.
    // 현판이 기대는 상자는 카드와 크기가 같다.
    expect(board?.parentElement).toHaveClass("relative", "max-w-[420px]");
    expect(board?.parentElement).toContainElement(container.querySelector("main"));
  });

  it("draws the two letters instead of typing them, so phones download no extra font", () => {
    const { container } = render(<AuthCard>폼</AuthCard>);
    const board = container.querySelector("[data-signboard]");
    expect(board?.textContent).toBe("");
    expect(board?.querySelector("svg")).toHaveClass("fill-sign-ink");
    expect(board?.querySelector("path")?.getAttribute("d")).toMatch(/^M[MLHVQCZ\d -]+Z$/);
  });

  it("keeps the signboard and roof as decoration, outside the card's content", () => {
    const { container } = render(<AuthCard>폼</AuthCard>);
    const card = container.querySelector("main");
    for (const selector of ["[data-signboard]", "[data-pavilion-roof]"]) {
      const piece = container.querySelector(selector);
      expect(piece).toHaveAttribute("aria-hidden");
      expect(piece).toHaveClass("pointer-events-none");
      expect(card?.contains(piece)).toBe(false);
    }
  });

  it("draws the roof beside the board, not in the tilting scene, and only from md up", () => {
    const { container } = render(<AuthCard>폼</AuthCard>);
    const roof = container.querySelector("[data-pavilion-roof]");
    expect(roof).toHaveClass("hidden", "md:block");
    expect(roof?.parentElement).toBe(container.querySelector("[data-signboard]")?.parentElement);
    expect(container.querySelector("[data-tea-scene]")?.contains(roof)).toBe(false);
  });

  it("leaves room for the signboard under a phone's notch, and 40px everywhere else", () => {
    const { container } = render(<AuthCard>폼</AuthCard>);
    expect(container.firstElementChild).toHaveClass(
      "pt-[max(2.5rem,calc(env(safe-area-inset-top)+1.75rem))]",
      "pb-10",
    );
  });

  it("keeps the letters readable on the wood in both themes", () => {
    for (const theme of ["light", "dark"] as const) {
      expect(contrast(token("sign-ink", theme), token("sign-wood", theme)), theme).toBeGreaterThan(7);
    }
  });
});
