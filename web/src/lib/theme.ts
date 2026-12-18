// Light / dark theme (운하 brief, 2026-12-16). The choice lives in this browser only
// (localStorage); with none saved, the device's own setting decides.
// 밝은·어두운 화면 (운하 브리프, 2026-12-16). 선택은 이 브라우저에만 저장한다
// (localStorage). 저장된 게 없으면 기기 설정을 따른다.

export type Theme = "light" | "dark";

export const THEME_KEY = "dajung-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

// Phone address-bar colour per theme (운하 2026-12-18): light keeps the espresso brown it
// always had; dark matches the dark top bar (--color-canvas in the .dark block).
// 테마별 휴대폰 주소창 색 (운하 2026-12-18): 밝은 화면은 원래의 에스프레소 갈색, 어두운
// 화면은 어두운 윗줄(.dark 블록의 --color-canvas)과 같다.
export const THEME_COLORS: Record<Theme, string> = { light: "#422A1E", dark: "#211D19" };

// Point every theme-color tag at the page's theme, so a saved choice wins over the
// phone's own light/dark setting.
// 모든 theme-color 태그를 페이지 테마에 맞춘다. 저장한 선택이 휴대폰 설정보다 앞선다.
export function syncThemeColor(theme: Theme) {
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", THEME_COLORS[theme]);
  }
}

// Runs in <head> before first paint, so a dark page never flashes white.
// 첫 화면 전에 <head>에서 돈다. 어두운 페이지가 하얗게 번쩍이지 않게.
export const THEME_BOOT_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});var d=s?s==="dark":window.matchMedia(${JSON.stringify(
  DARK_QUERY,
)}).matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export function currentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

export function applyTheme(theme: Theme, save: boolean) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  syncThemeColor(theme);
  if (!save) return;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private mode may refuse storage; the theme still applies for this visit.
    // 사생활 보호 모드는 저장을 막을 수 있다. 이번 방문에는 그래도 적용된다.
  }
}

// Calls back whenever the theme may have changed: the class on <html>, the device
// setting (followed only while nothing is saved), or another tab's choice.
// 테마가 바뀌었을 수 있을 때마다 부른다: <html> 클래스, 기기 설정(저장된 게 없을
// 때만 따른다), 다른 탭의 선택.
export function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  // Some embedded browsers (and jsdom) have no matchMedia: then only the class and
  // other tabs are followed.
  // 일부 내장 브라우저(와 jsdom)에는 matchMedia가 없다: 그때는 클래스와 다른 탭만 따른다.
  const media = typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;
  const onMedia = (event: MediaQueryListEvent) => {
    if (savedTheme() === null) applyTheme(event.matches ? "dark" : "light", false);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_KEY) return;
    const theme = savedTheme();
    applyTheme(theme ?? (media?.matches ? "dark" : "light"), false);
  };
  media?.addEventListener("change", onMedia);
  window.addEventListener("storage", onStorage);
  return () => {
    observer.disconnect();
    media?.removeEventListener("change", onMedia);
    window.removeEventListener("storage", onStorage);
  };
}
