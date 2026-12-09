import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { withRequestOrigin } from "@/lib/request-origin";

// Auth.js builds redirects (logout → /login) from the request URL, which the
// server fills with its bind address; give it the browser's address instead.
// Auth.js는 요청 URL로 리다이렉트(로그아웃 → /login)를 만드는데 서버가 그 자리에
// 바인드 주소를 넣으므로, 브라우저가 쓴 주소로 바꿔 준다.
export const GET = (req: NextRequest) => handlers.GET(withRequestOrigin(req));
export const POST = (req: NextRequest) => handlers.POST(withRequestOrigin(req));
