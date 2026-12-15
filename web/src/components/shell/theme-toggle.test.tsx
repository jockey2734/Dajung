import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { THEME_BOOT_SCRIPT, THEME_KEY } from "@/lib/theme";

import { ThemeToggle } from "./theme-toggle";

let systemDark = false;
const listeners: Array<(event: { matches: boolean }) => void> = [];

beforeEach(() => {
  systemDark = false;
  listeners.length = 0;
  localStorage.clear();
  document.documentElement.className = "";
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      get matches() {
        return systemDark;
      },
      addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.push(fn),
      removeEventListener: vi.fn(),
    })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const boot = () => new Function(THEME_BOOT_SCRIPT)();
const isDark = () => document.documentElement.classList.contains("dark");

describe("theme boot script (운하 brief, 2026-12-16)", () => {
  it("follows the device setting when nothing is saved", () => {
    boot();
    expect(isDark()).toBe(false);
    systemDark = true;
    boot();
    expect(isDark()).toBe(true);
  });

  it("lets a saved choice win over the device setting", () => {
    systemDark = true;
    localStorage.setItem(THEME_KEY, "light");
    boot();
    expect(isDark()).toBe(false);
    systemDark = false;
    localStorage.setItem(THEME_KEY, "dark");
    boot();
    expect(isDark()).toBe(true);
  });
});

describe("ThemeToggle", () => {
  it("switches the theme, saves it and names the next step", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    const button = screen.getByRole("button", { name: "어두운 화면으로 바꾸기" });
    await user.click(button);
    expect(isDark()).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(await screen.findByRole("button", { name: "밝은 화면으로 바꾸기" })).toBe(button);
    // Icons, not emoji: the moon hides and the sun shows through the dark variant.
    // 이모지 대신 아이콘: 다크 변형으로 달은 숨고 해가 보인다.
    const [moon, sun] = button.querySelectorAll("svg");
    expect(moon).toHaveClass("dark:hidden");
    expect(sun).toHaveClass("hidden", "dark:block");

    await user.click(button);
    expect(isDark()).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
  });

  it("follows a device change only while no choice is saved", async () => {
    render(<ThemeToggle />);
    act(() => listeners.forEach((fn) => fn({ matches: true })));
    expect(isDark()).toBe(true);
    expect(await screen.findByRole("button", { name: "밝은 화면으로 바꾸기" })).toBeInTheDocument();

    localStorage.setItem(THEME_KEY, "dark");
    act(() => listeners.forEach((fn) => fn({ matches: false })));
    expect(isDark()).toBe(true);
  });
});
