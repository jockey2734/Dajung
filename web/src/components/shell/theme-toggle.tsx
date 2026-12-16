"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

import { applyTheme, currentTheme, subscribeTheme, type Theme } from "@/lib/theme";

// Sun / moon switch in the header's icon group (운하 brief, 2026-12-16). The icon
// follows the <html> class through CSS, so the first paint already shows the right
// one; the name follows once the page is live.
// 머리글 아이콘 묶음의 해·달 스위치 (운하 브리프, 2026-12-16). 아이콘은 CSS로 <html>
// 클래스를 따라 첫 화면부터 맞고, 이름은 페이지가 살아나면 따라간다.
export function ThemeToggle() {
  const theme = useSyncExternalStore<Theme | null>(subscribeTheme, currentTheme, () => null);
  const label =
    theme === null ? "화면 밝기 바꾸기" : theme === "dark" ? "밝은 화면으로 바꾸기" : "어두운 화면으로 바꾸기";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => applyTheme(currentTheme() === "dark" ? "light" : "dark", true)}
      className="inline-flex size-8 items-center justify-center rounded-lg text-taupe transition-colors hover:bg-muted hover:text-espresso focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
    >
      <Moon aria-hidden="true" className="size-4 dark:hidden" />
      <Sun aria-hidden="true" className="hidden size-4 dark:block" />
    </button>
  );
}
