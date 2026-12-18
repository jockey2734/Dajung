import { UpdatesHistory } from "@/components/guide/updates-history";
import { getMe } from "@/lib/server-me";

// Full service history (운하 brief, 2026-12-18). Server component: the role comes from
// /auth/me so each account sees only its own level of changes.
// 전체 서비스 기록 (운하 브리프, 2026-12-18). 서버 컴포넌트: 역할을 /auth/me에서 받아
// 계정마다 자기 수준의 변경만 본다.
export default async function UpdatesPage() {
  const me = await getMe();
  return (
    <main className="flex flex-1 flex-col items-center bg-page px-4 py-8">
      <UpdatesHistory role={me?.role ?? null} />
    </main>
  );
}
