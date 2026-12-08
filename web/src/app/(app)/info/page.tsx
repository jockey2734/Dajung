import { redirect } from "next/navigation";
import { InfoEditor } from "@/components/info/info-editor";
import { resolveDocsGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";

// Live /auth/me role (ADR-034·035): normal members have no current-info page — back to chat.
// /auth/me 실값 역할 (ADR-034·035): 일반 부원은 현재 정보 페이지가 없다 — 채팅으로.
export default async function InfoPage() {
  const gate = resolveDocsGate(await getMe());
  if (gate) redirect(gate);
  return (
    <main className="flex h-full flex-col overflow-y-auto bg-surface-soft">
      <InfoEditor />
    </main>
  );
}
