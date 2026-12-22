import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NextRequest, type NextFetchEvent } from "next/server";

const authMock = vi.fn();
vi.mock("@/auth", () => ({ auth: (...args: unknown[]) => authMock(...args) }));

const { config, middleware } = await import("@/middleware");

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

describe("login guard for the welcome page", () => {
  it("covers /welcome, which sits outside app/(app)", () => {
    expect(config.matcher).toContain("/welcome");
  });
});

describe("login guard behind Caddy", () => {
  it("hands Auth.js the address the browser used, so HTTPS cookies and redirects match", () => {
    const req = new NextRequest("http://0.0.0.0:3000/chat", {
      headers: { host: "dajung.example.org", "x-forwarded-proto": "https" },
    });
    middleware(req, {} as NextFetchEvent);
    const seen = authMock.mock.calls[0]?.[0] as NextRequest;
    expect(seen.nextUrl.href).toBe("https://dajung.example.org/chat");
  });
});

