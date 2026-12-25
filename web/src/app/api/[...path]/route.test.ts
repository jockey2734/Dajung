import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getTokenMock = vi.fn();
vi.mock("next-auth/jwt", () => ({ getToken: (...args: unknown[]) => getTokenMock(...args) }));

const { GET, POST } = await import("./route");

afterEach(() => {
  vi.unstubAllGlobals();
  getTokenMock.mockReset();
});

function fakeUpstream(body: BodyInit | null, init?: ResponseInit) {
  return new Response(body, init);
}

describe("BFF proxy /api/[...path]", () => {
  it("returns 401 unauthenticated without an Auth.js session, and never calls fetch", async () => {
    getTokenMock.mockResolvedValue(null);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const req = new NextRequest("http://localhost:3000/api/pantry");
    const res = await GET(req, { params: Promise.resolve({ path: ["pantry"] }) });

    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("unauthenticated");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("attaches Authorization: Bearer <accessToken> and forwards path + query to API_BASE_URL", async () => {
    getTokenMock.mockResolvedValue({ accessToken: "jwt-abc" });
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(fakeUpstream(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);

    const req = new NextRequest("http://localhost:3000/api/pantry?sort=name");
    const res = await GET(req, { params: Promise.resolve({ path: ["pantry"] }) });

    expect(res.status).toBe(200);
    const [target, init] = fetchSpy.mock.calls[0] as [URL, RequestInit];
    expect(target.toString()).toBe("http://api:8000/pantry?sort=name");
    const headers = init.headers as Headers;
    expect(headers.get("authorization")).toBe("Bearer jwt-abc");
  });

  it("streams the upstream body through for POST without buffering it into a new object", async () => {
    getTokenMock.mockResolvedValue({ accessToken: "jwt-abc" });
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(
        fakeUpstream("event: done\ndata: {}\n\n", {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
      );
    vi.stubGlobal("fetch", fetchSpy);

    const req = new NextRequest("http://localhost:3000/api/chat/stream", {
      method: "POST",
      body: JSON.stringify({ query: "hi" }),
    });
    const res = await POST(req, { params: Promise.resolve({ path: ["chat", "stream"] }) });

    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toBe("event: done\ndata: {}\n\n");

    const [, init] = fetchSpy.mock.calls[0] as [URL, RequestInit & { duplex?: string }];
    expect(init.method).toBe("POST");
    expect(init.duplex).toBe("half");
  });

  // File downloads need their name and no-cache headers; lengths and cookies stay out (ADR-042).
  // 파일 내려받기는 이름과 캐시 금지 머리가 필요하다. 길이·쿠키는 넘기지 않는다 (ADR-042).
  it("forwards the download headers and nothing that could break or leak", async () => {
    getTokenMock.mockResolvedValue({ accessToken: "jwt-abc" });
    const disposition = "attachment; filename*=utf-8''%ED%85%8C%EC%8A%A4%ED%8A%B8.pdf";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        fakeUpstream("%PDF-1.4", {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": disposition,
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            "content-length": "999",
            "set-cookie": "a=b",
          },
        }),
      ),
    );

    const req = new NextRequest("http://localhost:3000/api/files/d1/download");
    const res = await GET(req, { params: Promise.resolve({ path: ["files", "d1", "download"] }) });

    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(disposition);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.text()).toBe("%PDF-1.4");
  });
});
