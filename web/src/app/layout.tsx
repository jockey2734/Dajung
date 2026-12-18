import type { Metadata, Viewport } from "next";
import {
  Gowun_Batang,
  IBM_Plex_Sans_KR,
  JetBrains_Mono,
  Noto_Sans_KR,
  Noto_Sans_SC,
  Noto_Serif_KR,
  Noto_Serif_SC,
} from "next/font/google";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { ThemeColorSync } from "@/components/shell/theme-color-sync";
import { THEME_BOOT_SCRIPT, THEME_COLORS } from "@/lib/theme";
import "./globals.css";

// Body and UI text: one Korean + Latin face on every device, with the weights the UI
// uses (DESIGN.md typography, 2026-12-09). Inter had no Hangul, so Korean fell back
// to each device's own font. Google serves the Korean glyphs as unicode-range slices,
// so a page downloads only the slices it uses.
// 본문·UI: 모든 기기에서 같은 한글+라틴 글꼴, UI가 쓰는 굵기만 (DESIGN.md 타이포,
// 2026-12-09). Inter에는 한글이 없어 한글이 기기마다 다른 글꼴로 보였다. 한글 글리프는
// unicode-range 조각으로 나뉘어 페이지가 쓰는 조각만 내려받는다.
const plexSansKr = IBM_Plex_Sans_KR({
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  // No preload: next/font marked every Korean slice for preload, so each first visit
  // fetched all of them (3.9 MB with both faces, live 2026-12-12). Without it the
  // browser fetches only the slices for characters on the page.
  // 미리 받기 끔: next/font가 한글 조각 전부를 미리 받기로 표시해 첫 방문마다 다 받았다
  // (두 글꼴 합쳐 3.9 MB, 2026-12-12 실측). 끄면 페이지에 있는 글자의 조각만 받는다.
  preload: false,
});

// Headings (h1–h3, globals.css): a pen-inspired serif for the tea club's warmth.
// 제목(h1–h3, globals.css): 차 동아리의 따뜻함을 위한 펜글씨풍 명조.
const gowunBatang = Gowun_Batang({
  variable: "--font-serif",
  weight: ["400", "700"],
  subsets: ["latin"],
  // No preload: next/font marked every Korean slice for preload, so each first visit
  // fetched all of them (3.9 MB with both faces, live 2026-12-12). Without it the
  // browser fetches only the slices for characters on the page.
  // 미리 받기 끔: next/font가 한글 조각 전부를 미리 받기로 표시해 첫 방문마다 다 받았다
  // (두 글꼴 합쳐 3.9 MB, 2026-12-12 실측). 끄면 페이지에 있는 글자의 조각만 받는다.
  preload: false,
});

// Hanja fallbacks (2026-12-12): neither face above has any hanja, so 茶正多情 and tea
// names came from each device's own font, or empty boxes. The browser walks the stack
// per character: Korean-style hanja from Noto KR first, then simplified or rarer ones
// (红, 洱) from Noto SC. No preload, and the files are unicode-range slices, so a page
// without hanja downloads nothing extra; next/font serves them from our own server.
// 한자 대체 글꼴 (2026-12-12): 위 글꼴에는 한자가 하나도 없어 茶正多情과 차 이름이
// 기기 글꼴로 나오거나 빈 네모가 됐다. 브라우저가 글자마다 차례로 찾는다: 한국식 한자는
// Noto KR 먼저, 간체·드문 글자(红, 洱)는 Noto SC. 미리 받지 않고 unicode-range 조각이라
// 한자 없는 페이지는 더 받지 않는다. next/font가 우리 서버에서 내려준다.
const hanjaSansKr = Noto_Sans_KR({
  variable: "--font-hanja-sans-kr",
  weight: ["400", "700"],
  preload: false,
});
const hanjaSansSc = Noto_Sans_SC({
  variable: "--font-hanja-sans-sc",
  weight: ["400", "700"],
  preload: false,
});
const hanjaSerifKr = Noto_Serif_KR({
  variable: "--font-hanja-serif-kr",
  weight: ["400", "700"],
  preload: false,
});
const hanjaSerifSc = Noto_Serif_SC({
  variable: "--font-hanja-serif-sc",
  weight: ["400", "700"],
  preload: false,
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "다정 AI",
  description: "다정 운영진 지식관리·인수인계·예산 보조 AI",
  manifest: "/manifest.json",
};

// webapp-spec S7: theme_color/background_color duplicated here from
// manifest.json — Next 14+ moved theme-color out of `metadata` into this
// separate `viewport` export (browser install-prompt chrome reads this one).
// webapp-spec S7: manifest.json의 theme_color/background_color를 여기서도
// 반복 — Next 14+부터 theme-color가 `metadata`에서 이 별도 `viewport` export로
// 옮겨졌다(브라우저 설치 프롬프트 크롬이 이걸 읽는다).
export const viewport: Viewport = {
  // One tag per phone setting; ThemeColorSync then follows a saved choice (운하 2026-12-18).
  // 휴대폰 설정마다 태그 하나. 저장한 선택은 ThemeColorSync가 따른다 (운하 2026-12-18).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  // Lets env(safe-area-inset-*) report the iPhone home-bar inset (bottom tab bar).
  // env(safe-area-inset-*)가 아이폰 홈 바 여백을 알려 주게 한다 (아래 탭 바).
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The font variables sit on <html> because globals.css sets the page font there:
    // on <body> they were one level too low, so <html> read the theme's self-referencing
    // --font-sans, the declaration failed, and text fell back to the browser default.
    // 폰트 변수는 <html>에 둔다. globals.css가 페이지 글꼴을 거기서 정하기 때문이다.
    // <body>에 두면 한 단계 낮아 <html>이 테마의 자기 참조 --font-sans를 읽어 선언이
    // 무효가 되고 글자가 브라우저 기본 글꼴로 나왔다.
    // suppressHydrationWarning: the boot script adds "dark" to <html> before React
    // hydrates, which is intended.
    // suppressHydrationWarning: 부팅 스크립트가 React보다 먼저 <html>에 "dark"를 단다.
    // 의도한 것이다.
    <html
      lang="ko"
      suppressHydrationWarning
      className={[
        plexSansKr,
        gowunBatang,
        jetbrainsMono,
        hanjaSansKr,
        hanjaSansSc,
        hanjaSerifKr,
        hanjaSerifSc,
      ]
        .map((font) => font.variable)
        .join(" ")}
    >
      <head>
        {/* Theme before first paint, so a dark page never flashes white (운하 brief,
            2026-12-16).
            첫 화면 전에 테마를 정한다. 어두운 페이지가 하얗게 번쩍이지 않게 (운하 브리프,
            2026-12-16). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <ThemeColorSync />
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
