import { redirect } from "next/navigation";
import { NoteEditor } from "@/components/notes/note-editor";
import { resolveDocsGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";

// Live /auth/me role (ADR-034·036): normal members have no notes — back to chat.
// /auth/me 실값 역할 (ADR-034·036): 일반 부원은 노트가 없다 — 채팅으로.
export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const gate = resolveDocsGate(await getMe());
  if (gate) redirect(gate);
  const { id } = await params;
  return (
    <main className="flex flex-1 flex-col overflow-y-auto bg-page">
      <NoteEditor docId={id} />
    </main>
  );
}
