import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WelcomeHero } from "@/components/welcome/welcome-hero";
import { WelcomeRooms } from "@/components/welcome/welcome-rooms";
import { resolveAppGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";
import { getMinutesEnabled } from "@/lib/server-minutes";

// Members only (middleware), and never listed by search engines (운하, 2026-12-23).
// 부원 전용(미들웨어)이고, 검색엔진에 올리지 않는다 (운하, 2026-12-23).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// The once-a-day welcome page (운하 brief, 2026-12-23): outside the app shell, so no top
// bar or tab bar — a full-screen hero, then the rooms. A forced password change still
// comes first, as in the app layout.
// 하루 한 번 첫 화면 (운하 브리프, 2026-12-23): 앱 틀 밖이라 위 막대·탭 바가 없다 — 전체
// 화면 히어로, 그다음 방 타일. 앱 레이아웃처럼 강제 비밀번호 변경이 먼저다.
export default async function WelcomePage() {
  const me = await getMe();
  const gate = resolveAppGate(me);
  if (gate) redirect(gate);
  const role = me?.role ?? null;
  const minutes = await getMinutesEnabled(role);

  return (
    <main className="min-h-dvh bg-room">
      <WelcomeHero roomsId="rooms" />
      <WelcomeRooms role={role} id="rooms" minutes={minutes} />
    </main>
  );
}
