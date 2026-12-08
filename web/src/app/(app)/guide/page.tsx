import { GuideContent } from "@/components/guide/guide-content";
import { getMe } from "@/lib/server-me";
import { getSupportContact } from "@/lib/support";

// In-app guide (owner decision 2026-12-08). A server component: the role comes
// from the live /auth/me value and the support contact from the server's
// environment, read on every request — the real contact never ships in git.
// 앱 안 이용 안내 (운하 결정 2026-12-08). 서버 컴포넌트: 역할은 /auth/me 실값,
// 문의처는 서버 환경변수에서 요청마다 읽는다 — 실제 연락처는 git에 없다.
export default async function GuidePage() {
  const me = await getMe();
  return (
    <main className="flex h-full flex-col items-center overflow-y-auto bg-surface-soft px-4 py-8">
      <GuideContent role={me?.role ?? null} contact={getSupportContact()} />
    </main>
  );
}
