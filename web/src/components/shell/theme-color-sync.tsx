"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { currentTheme, subscribeTheme, syncThemeColor } from "@/lib/theme";

// Keeps the phone address bar in the page's theme (운하 2026-12-18). The theme-color tags
// follow the phone's light/dark setting by themselves; this makes a saved choice win, on
// load, after each page change and whenever the theme flips.
// 휴대폰 주소창을 페이지 테마에 맞춘다 (운하 2026-12-18). theme-color 태그는 원래 휴대폰
// 설정을 따른다. 이 컴포넌트가 처음 열 때, 페이지를 옮길 때, 테마가 바뀔 때마다 저장한
// 선택을 앞세운다.
export function ThemeColorSync() {
  const pathname = usePathname();
  useEffect(() => {
    syncThemeColor(currentTheme());
    return subscribeTheme(() => syncThemeColor(currentTheme()));
  }, [pathname]);
  return null;
}
