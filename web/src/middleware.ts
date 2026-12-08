export { auth as middleware } from "@/auth";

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
    "/info/:path*",
    "/password",
  ],
};
