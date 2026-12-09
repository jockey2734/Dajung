import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { withRequestOrigin } from "./request-origin";

// next dev / the standalone server fill req.url with their bind address
// (HOSTNAME=0.0.0.0), so Auth.js built logout links to http://0.0.0.0:3000.
// next dev·standalone 서버는 req.url에 바인드 주소(HOSTNAME=0.0.0.0)를 넣어,
// Auth.js가 로그아웃 링크를 http://0.0.0.0:3000으로 만들었다.
const bound = (headers: Record<string, string>) =>
  new NextRequest("http://0.0.0.0:3000/api/auth/signout?x=1", { headers });

describe("withRequestOrigin", () => {
  it("uses the Host the browser sent (localhost)", () => {
    expect(withRequestOrigin(bound({ host: "localhost:3000" })).url).toBe(
      "http://localhost:3000/api/auth/signout?x=1",
    );
  });

  it("prefers the proxy's forwarded host and protocol (Caddy)", () => {
    const req = withRequestOrigin(
      bound({ host: "web:3000", "x-forwarded-host": "dajung.example.org", "x-forwarded-proto": "https" }),
    );
    expect(req.url).toBe("https://dajung.example.org/api/auth/signout?x=1");
  });

  it("takes the first value when a proxy chain lists several", () => {
    const req = withRequestOrigin(
      bound({ host: "web:3000", "x-forwarded-host": "a.example.org, b.example.org", "x-forwarded-proto": "https, http" }),
    );
    expect(req.url).toBe("https://a.example.org/api/auth/signout?x=1");
  });

  it("keeps the method, headers and body", async () => {
    const req = withRequestOrigin(
      new NextRequest("http://0.0.0.0:3000/api/auth/signout", {
        method: "POST",
        headers: { host: "localhost:3000", "content-type": "application/x-www-form-urlencoded" },
        body: "csrfToken=t",
      }),
    );
    expect(req.method).toBe("POST");
    expect(req.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(await req.text()).toBe("csrfToken=t");
  });

  it("leaves the request alone without a usable host", () => {
    const req = bound({});
    expect(withRequestOrigin(req)).toBe(req);
  });
});

describe("isSecureRequest", () => {
  it("is true only when Caddy says the browser used HTTPS", async () => {
    const { isSecureRequest } = await import("./request-origin");
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "https, http" }))).toBe(true);
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "http" }))).toBe(false);
    expect(isSecureRequest(new Headers())).toBe(false);
  });
});
