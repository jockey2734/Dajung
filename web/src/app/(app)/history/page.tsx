import { redirect } from "next/navigation";
import { TimelineClient } from "@/components/timeline/timeline-client";
import { resolveDocsGate } from "@/lib/admin-access";
import { getMe } from "@/lib/server-me";

// 연혁 (2026-12-12): 집행부 only — normal members go back to chat (운하 2026-12-12). The
// page itself scrolls with the window so the wide-screen track can pin to the screen.
// 연혁 (2026-12-12): 집행부만 — 일반 부원은 채팅으로 (운하 2026-12-12). 넓은 화면 트랙이
// 화면에 고정되도록 페이지가 창과 함께 스크롤한다.
export default async function HistoryPage() {
  const gate = resolveDocsGate(await getMe());
  if (gate) redirect(gate);
  return (
    <div className="flex flex-1 flex-col bg-page">
      <TimelineClient />
    </div>
  );
}
