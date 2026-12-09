import type { Metadata, Viewport } from "next";
import { Gowun_Batang, IBM_Plex_Sans_KR, JetBrains_Mono } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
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
});

// Headings (h1–h3, globals.css): a pen-inspired serif for the tea club's warmth.
// 제목(h1–h3, globals.css): 차 동아리의 따뜻함을 위한 펜글씨풍 명조.
const gowunBatang = Gowun_Batang({
  variable: "--font-serif",
  weight: ["400", "700"],
  subsets: ["latin"],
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
  themeColor: "#422A1E",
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
    <html
      lang="ko"
      className={`${plexSansKr.variable} ${gowunBatang.variable} ${jetbrainsMono.variable}`}
    >
      <body className="antialiased">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
