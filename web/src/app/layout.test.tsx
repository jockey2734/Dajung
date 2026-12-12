import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/font/google", () => ({
  IBM_Plex_Sans_KR: () => ({ variable: "font-sans-var" }),
  Gowun_Batang: () => ({ variable: "font-serif-var" }),
  JetBrains_Mono: () => ({ variable: "font-mono-var" }),
  Noto_Sans_KR: () => ({ variable: "hanja-sans-kr-var" }),
  Noto_Sans_SC: () => ({ variable: "hanja-sans-sc-var" }),
  Noto_Serif_KR: () => ({ variable: "hanja-serif-kr-var" }),
  Noto_Serif_SC: () => ({ variable: "hanja-serif-sc-var" }),
}));
vi.mock("@/components/pwa/service-worker-register", () => ({ ServiceWorkerRegister: () => null }));
// The stylesheet needs the Tailwind PostCSS pipeline, which the test runner does not load.
// 스타일시트는 Tailwind PostCSS 파이프라인이 필요한데 테스트 러너는 이를 싣지 않는다.
vi.mock("./globals.css", () => ({}));

const { default: RootLayout } = await import("@/app/layout");

describe("RootLayout fonts (DESIGN.md typography)", () => {
  it("puts the font variables on <html>, where globals.css sets the page font", () => {
    // Live until 2026-12-09: the variables sat on <body>, so <html> read the theme's
    // self-referencing --font-sans, the declaration failed and text showed in Times.
    // 2026-12-09까지 라이브: 변수가 <body>에 있어 <html>이 테마의 자기 참조 --font-sans를
    // 읽고 선언이 무효가 되어 글자가 Times로 나왔다.
    const markup = renderToStaticMarkup(
      <RootLayout>
        <p>본문</p>
      </RootLayout>,
    );
    const htmlTag = markup.match(/<html[^>]*>/)?.[0] ?? "";
    const bodyTag = markup.match(/<body[^>]*>/)?.[0] ?? "";
    // Hanja fallbacks too (2026-12-12): globals.css lists them after each face.
    // 한자 대체 글꼴도 (2026-12-12): globals.css가 각 글꼴 뒤에 둔다.
    for (const variable of [
      "font-sans-var",
      "font-serif-var",
      "font-mono-var",
      "hanja-sans-kr-var",
      "hanja-sans-sc-var",
      "hanja-serif-kr-var",
      "hanja-serif-sc-var",
    ]) {
      expect(htmlTag).toContain(variable);
      expect(bodyTag).not.toContain(variable);
    }
  });
});
