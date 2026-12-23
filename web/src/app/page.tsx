import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { rootDestination, welcomeDayKey, WELCOME_COOKIE } from "@/lib/welcome";

// The site root sends signed-out visitors to sign in, and members to the welcome page
// on the day's first open or to chat after that (운하 brief, 2026-12-23).
// 사이트 첫 주소: 로그아웃이면 로그인으로, 부원은 그날 처음이면 첫 화면, 아니면 채팅으로
// 보낸다 (운하 브리프, 2026-12-23).
export default async function RootPage() {
  const session = await auth();
  const seenDay = (await cookies()).get(WELCOME_COOKIE)?.value;
  redirect(rootDestination(Boolean(session), seenDay, welcomeDayKey()));
}
