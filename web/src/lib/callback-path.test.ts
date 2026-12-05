import { describe, expect, it } from "vitest";
import { safeCallbackPath } from "@/lib/callback-path";

describe("safeCallbackPath", () => {
  it("falls back to /chat when there is no callbackUrl", () => {
    expect(safeCallbackPath(null)).toBe("/chat");
    expect(safeCallbackPath("")).toBe("/chat");
  });

  it("keeps a same-site path with its query and hash", () => {
    expect(safeCallbackPath("/admin")).toBe("/admin");
    expect(safeCallbackPath("/files?tab=docs#top")).toBe("/files?tab=docs#top");
  });

  it("drops the dev server's 0.0.0.0 origin and keeps the path", () => {
    // The middleware builds callbackUrl from the address the dev server listens on.
    // 미들웨어는 dev 서버가 듣는 주소로 callbackUrl을 만든다.
    expect(safeCallbackPath("http://0.0.0.0:3000/admin")).toBe("/admin");
  });

  it("never leaves the site, whatever host the callbackUrl names", () => {
    expect(safeCallbackPath("https://evil.example/phish")).toBe("/phish");
    expect(safeCallbackPath("//evil.example/phish")).toBe("/phish");
    expect(safeCallbackPath("/\\evil.example/phish")).toBe("/phish");
    expect(safeCallbackPath("http://0.0.0.0:3000//evil.example")).toBe("/chat");
  });

  it("refuses non-web schemes", () => {
    expect(safeCallbackPath("javascript:alert(1)")).toBe("/chat");
    expect(safeCallbackPath("data:text/html,hi")).toBe("/chat");
  });
});
