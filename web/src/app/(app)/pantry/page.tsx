import { redirect } from "next/navigation";
import { PantryClient } from "@/components/pantry/pantry-client";
import { resolveDocsGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";

// Live /auth/me role (ADR-034): normal members have no pantry — back to chat.
// /auth/me 실값 역할 (ADR-034): 일반 부원은 찻장이 없다 — 채팅으로.
export default async function PantryPage() {
  const gate = resolveDocsGate(await getMe());
  if (gate) redirect(gate);
  return (
    <main className="flex flex-1 flex-col overflow-y-auto bg-surface-soft">
      <PantryClient />
    </main>
  );
}
