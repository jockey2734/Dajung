import type { NextFetchEvent, NextRequest } from "next/server";
import { auth } from "@/auth";
import { withRequestOrigin } from "@/lib/request-origin";

// Auth.js picks the session cookie name (`__Secure-` on HTTPS) and builds the /login
// redirect from req.url, which holds the bind address (http://0.0.0.0:3000) behind
// Caddy. Rebuilding it from the forwarded headers first keeps HTTPS visitors signed in
// and sends redirects to the real address, as the auth route already does (#140).
// Auth.js는 req.url로 세션 쿠키 이름(HTTPS면 `__Secure-`)을 고르고 /login 리다이렉트를
// 만든다. Caddy 뒤에서 req.url은 바인드 주소(http://0.0.0.0:3000)라, 먼저 forwarded
// 헤더로 다시 만들어 HTTPS 방문자의 로그인을 지키고 실제 주소로 보낸다 (#140과 같다).
type AuthMiddleware = (req: NextRequest, event: NextFetchEvent) => ReturnType<typeof fetch> | Response | undefined;
const authMiddleware = auth as unknown as AuthMiddleware;

export function middleware(req: NextRequest, event: NextFetchEvent) {
  return authMiddleware(withRequestOrigin(req), event);
}

// Every page under app/(app) must be listed here (middleware.test.ts checks).
// app/(app) 아래 모든 페이지가 여기 있어야 한다 (middleware.test.ts가 확인).
export const config = {
  matcher: [
    "/chat/:path*",
    "/pantry/:path*",
    "/files/:path*",
    "/admin/:path*",
    "/me/:path*",
    "/guide/:path*",
    "/minutes/:path*",
    "/info/:path*",
    "/history/:path*",
    "/activities/:path*",
    "/password",
    // The once-a-day welcome page lives outside app/(app) but is for members only.
    // 하루 한 번 첫 화면은 app/(app) 밖에 있지만 부원 전용이다.
    "/welcome",
  ],
};
