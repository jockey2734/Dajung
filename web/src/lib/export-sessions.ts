// Download my selected conversations as one Markdown file (운하 결정 2026-12-19).
// 내가 고른 대화들을 Markdown 파일 하나로 내려받는다 (운하 결정 2026-12-19).

function filenameFromDisposition(header: string | null, count: number): string {
  const match = header?.match(/filename="([^"]+)"/);
  if (match) return match[1];
  const date = new Date().toISOString().slice(0, 10);
  return count === 1 ? `chat-${date}.md` : `dajung-chats-${date}.md`;
}

export async function downloadSessionsMarkdown(sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  const res = await fetch("/api/sessions/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_ids: sessionIds }),
  });
  if (!res.ok) throw new Error("export failed");
  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get("content-disposition"), sessionIds.length);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
