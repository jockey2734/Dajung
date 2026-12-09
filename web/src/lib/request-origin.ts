import { NextRequest } from "next/server";

const first = (value: string | null) => value?.split(",")[0]?.trim() || null;

/** Whether the browser reached the site over HTTPS (Caddy sets X-Forwarded-Proto).
 *
 * Auth.js names the session cookie `__Secure-authjs.session-token` on HTTPS and
 * `authjs.session-token` on plain HTTP. getToken() does not look at the request for
 * that, so every caller must pass `secureCookie` or it reads the wrong cookie and
 * treats a signed-in HTTPS visitor as logged out.
 *
 * 브라우저가 HTTPS로 왔는지 (Caddy가 X-Forwarded-Proto를 단다). Auth.js는 HTTPS에서
 * 세션 쿠키를 `__Secure-authjs.session-token`, HTTP에서 `authjs.session-token`으로
 * 부른다. getToken()은 이를 요청에서 알아내지 않아, 호출마다 `secureCookie`를 넘기지
 * 않으면 엉뚱한 쿠키를 읽어 로그인한 HTTPS 방문자를 로그아웃 상태로 본다.
 */
export function isSecureRequest(headers: Headers): boolean {
  return first(headers.get("x-forwarded-proto")) === "https";
}

/** Rebuild a request's URL from the address the browser actually used.
 *
 * next dev and the standalone server put their bind address (HOSTNAME=0.0.0.0)
 * into req.url, and Auth.js builds its redirects from req.url, so logout sent
 * people to http://0.0.0.0:3000/login. The Host / X-Forwarded-* headers carry
 * the real address (Caddy sets the forwarded ones); auth.ts already trusts them
 * (trustHost), so this adds no new trust.
 *
 * 브라우저가 실제로 쓴 주소로 요청 URL을 다시 만든다. next dev·standalone 서버는
 * req.url에 바인드 주소(HOSTNAME=0.0.0.0)를 넣고 Auth.js는 req.url로 리다이렉트를
 * 만들어, 로그아웃이 http://0.0.0.0:3000/login으로 갔다. 실제 주소는 Host·X-Forwarded-*
 * 헤더에 있다(Caddy가 forwarded를 단다). auth.ts가 이미 이를 믿으므로(trustHost)
 * 새로 믿는 것은 없다.
 */
export function withRequestOrigin(req: NextRequest): NextRequest {
  const host = first(req.headers.get("x-forwarded-host")) ?? first(req.headers.get("host"));
  if (!host) return req;
  const proto = first(req.headers.get("x-forwarded-proto")) ?? req.nextUrl.protocol.replace(/:$/, "");
  let origin: string;
  try {
    origin = new URL(`${proto}://${host}`).origin;
  } catch {
    return req;
  }
  if (origin === req.nextUrl.origin) return req;
  // Copy method, headers and body explicitly: passing the request itself as the
  // init object does not carry them over in every runtime.
  // method·headers·body를 직접 옮긴다: 요청 자체를 init으로 넘기면 런타임에 따라 빠진다.
  const init: NonNullable<ConstructorParameters<typeof NextRequest>[1]> & { duplex: "half" } = {
    method: req.method,
    headers: req.headers,
    body: req.body,
    duplex: "half",
  };
  return new NextRequest(req.nextUrl.href.replace(req.nextUrl.origin, origin), init);
}
