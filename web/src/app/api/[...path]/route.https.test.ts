// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";

// Over HTTPS Auth.js names the session cookie `__Secure-authjs.session-token`.
// The BFF must read that one, or every signed-in HTTPS visitor gets 401 (2026-12-09).
// HTTPS에서 Auth.js 세션 쿠키 이름은 `__Secure-authjs.session-token`이다. BFF가 이를
// 읽지 못하면 로그인한 HTTPS 방문자가 모두 401을 받는다 (2026-12-09).
const SECRET = "test-secret-for-https-cookie";
const SECURE = "__Secure-authjs.session-token";
const PLAIN = "authjs.session-token";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(Response.json({ ok: true }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

async function cookie(name: string): Promise<string> {
  const value = await encode({ token: { accessToken: "api-jwt" }, secret: SECRET, salt: name });
  return `${name}=${value}`;
}

async function call(headers: Record<string, string>): Promise<Response> {
  const { GET } = await import("./route");
  const req = new NextRequest("http://0.0.0.0:3000/api/sessions", { headers });
  return GET(req, { params: Promise.resolve({ path: ["sessions"] }) });
}

function bearer(): string | undefined {
  const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
  return new Headers(init?.headers).get("authorization") ?? undefined;
}

describe("BFF session cookie", () => {
  it("reads the __Secure- cookie when the browser came over HTTPS", async () => {
    const res = await call({ cookie: await cookie(SECURE), "x-forwarded-proto": "https" });
    expect(res.status).toBe(200);
    expect(bearer()).toBe("Bearer api-jwt");
  });

  it("still reads the plain cookie on http://localhost", async () => {
    const res = await call({ cookie: await cookie(PLAIN) });
    expect(res.status).toBe(200);
    expect(bearer()).toBe("Bearer api-jwt");
  });

  it("does not accept a plain cookie as an HTTPS session", async () => {
    const res = await call({ cookie: await cookie(PLAIN), "x-forwarded-proto": "https" });
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
