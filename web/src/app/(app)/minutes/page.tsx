import { redirect } from "next/navigation";
import { MinutesList } from "@/components/minutes/minutes-list";
import { getMe } from "@/lib/server-me";
import { getMinutesEnabled } from "@/lib/server-minutes";

// 회의록 (ADR-048): 집행부 only, and only while the api switch is on.
// 회의록 (ADR-048): 집행부에게만, api 스위치가 켜져 있을 때만.
export default async function MinutesPage() {
  if (!(await getMinutesEnabled((await getMe())?.role ?? null))) redirect("/chat");
  return (
    <main className="flex flex-1 flex-col bg-page">
      <MinutesList />
    </main>
  );
}
