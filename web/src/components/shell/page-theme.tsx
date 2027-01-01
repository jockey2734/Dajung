"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

// Page colour themes (globals.css [data-page]). Chat and every other page keep
// the default logo espresso.
// 페이지 색 테마 (globals.css [data-page]). 채팅과 나머지 페이지는 기본 로고 에스프레소.
export type PageTheme = "pantry" | "files" | "minutes" | "info" | "history" | "hall" | "activities";

const THEMES: { prefix: string; theme: PageTheme }[] = [
  { prefix: "/pantry", theme: "pantry" },
  { prefix: "/files", theme: "files" },
  { prefix: "/minutes", theme: "minutes" },
  { prefix: "/info", theme: "info" },
  { prefix: "/activities", theme: "activities" },
  // Before /history: the first matching prefix wins.
  // /history보다 앞에 — 먼저 맞는 접두어가 이긴다.
  { prefix: "/history/hall-of-fame", theme: "hall" },
  { prefix: "/history", theme: "history" },
];

export function pageThemeFor(pathname: string): PageTheme | undefined {
  return THEMES.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`))
    ?.theme;
}

export function PageThemeScope({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const theme = pageThemeFor(usePathname());

  // Dialogs render in a portal under <body>, outside this div, so <body> carries
  // the theme too. The div attribute still themes the first, server-rendered
  // paint before this effect runs.
  // 다이얼로그는 <body> 아래 포털로 그려져 이 div 밖이라 <body>에도 테마를 단다.
  // div 속성은 이 effect 전, 서버 렌더 첫 화면을 테마로 칠한다.
  useEffect(() => {
    if (theme) document.body.dataset.page = theme;
    else delete document.body.dataset.page;
    return () => {
      delete document.body.dataset.page;
    };
  }, [theme]);

  return (
    <div data-page={theme} className={className}>
      {children}
    </div>
  );
}
