import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));

const { config } = await import("@/middleware");

describe("login guard (middleware matcher)", () => {
  it("covers every page in the signed-in app", () => {
    // Live 2026-12-07: /me shipped without a matcher entry and rendered logged out
    // (no account data, but no redirect to /login either).
    // 2026-12-07 실측: /me가 matcher 없이 나가 로그아웃 상태로도 렌더됐다 (계정
    // 정보는 없었지만 /login으로 보내지도 않았다).
    const appDir = path.resolve(__dirname, "app/(app)");
    const pages = readdirSync(appDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(pages).toContain("me");
    for (const page of pages) {
      expect(config.matcher).toContain(`/${page}/:path*`);
    }
  });
});
