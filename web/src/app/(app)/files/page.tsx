import { redirect } from "next/navigation";
import { FilesClient } from "@/components/files/files-client";
import { resolveDocsGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";

// Live /auth/me role (ADR-034): normal members have no documents — back to chat.
// /auth/me 실값 역할 (ADR-034): 일반 부원은 자료이 없다 — 채팅으로.
export default async function FilesPage() {
  const gate = resolveDocsGate(await getMe());
  if (gate) redirect(gate);
  return (
    <main className="flex h-full flex-col overflow-y-auto bg-surface-soft">
      <FilesClient />
    </main>
  );
}
