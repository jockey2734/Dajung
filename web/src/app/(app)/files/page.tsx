import { redirect } from "next/navigation";
import { FilesClient } from "@/components/files/files-client";
import { resolveDocsGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";

// Live /auth/me role (ADR-034): normal members have no documents — back to chat.
// /auth/me 실값 역할 (ADR-034): 일반 부원은 자료이 없다 — 채팅으로.
export default async function FilesPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const gate = resolveDocsGate(await getMe());
  if (gate) redirect(gate);
  // ?q= opens the list already searched (피드백 tab links, 2026-12-13).
  // ?q=는 이미 검색된 목록을 연다 (피드백 탭 링크, 2026-12-13).
  const { q } = await searchParams;
  const initialQuery = (Array.isArray(q) ? q[0] : q)?.slice(0, 200) ?? "";
  return (
    <main className="mesh-files flex flex-1 flex-col overflow-y-auto">
      <FilesClient initialQuery={initialQuery} />
    </main>
  );
}
