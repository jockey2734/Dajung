import { GuideContent } from "@/components/guide/guide-content";
import { getMinutesEnabled } from "@/lib/server-minutes";
import { getMe } from "@/lib/server-me";
import { getSupportContact } from "@/lib/support";

// In-app guide (owner decision 2026-12-08). A server component: the role comes
// from the live /auth/me value and the support contact from the server's
// environment, read on every request — the real contact never ships in git.
// 앱 안 이용 안내 (운하 결정 2026-12-08). 서버 컴포넌트: 역할은 /auth/me 실값,
// 문의처는 서버 환경변수에서 요청마다 읽는다 — 실제 연락처는 git에 없다.
export default async function GuidePage() {
  const role = (await getMe())?.role ?? null;
  const minutes = await getMinutesEnabled(role);
  return (
    // No overflow box here: the document scrolls, so the contents column can stick
    // (운하 brief, 2026-12-16).
    // 여기에 overflow 상자를 두지 않는다: 문서가 스크롤되어야 목차 단이 붙어 있다
    // (운하 브리프, 2026-12-16).
    <main className="flex flex-1 flex-col items-center bg-page px-4 py-8">
      <GuideContent role={role} minutes={minutes} contact={getSupportContact()} />
    </main>
  );
}
