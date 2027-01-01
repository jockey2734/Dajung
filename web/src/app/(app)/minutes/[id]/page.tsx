import { redirect } from "next/navigation";
import { MinutesEditor } from "@/components/minutes/minutes-editor";
import { getMe } from "@/lib/server-me";
import { getMinutesEnabled } from "@/lib/server-minutes";

export default async function MinutesDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getMinutesEnabled((await getMe())?.role ?? null))) redirect("/chat");
  const { id } = await params;
  // A new key per meeting: one meeting's unsaved text must never land in another.
  // 회의마다 새 key. 한 회의의 저장 안 된 글이 다른 회의로 가면 안 된다.
  return (
    <main className="flex flex-1 flex-col bg-page">
      <MinutesEditor key={id} id={id} />
    </main>
  );
}
