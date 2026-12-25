// Download my selected conversations as one Markdown file (운하 결정 2026-12-19).
// 내가 고른 대화들을 Markdown 파일 하나로 내려받는다 (운하 결정 2026-12-19).

// Today's date in Korea as YYYY-MM-DD. toISOString() alone is UTC, which named a
// file exported before 9 a.m. KST with yesterday's date (fixed 2026-12-25).
// 한국 날짜 YYYY-MM-DD. toISOString()만 쓰면 UTC라 오전 9시 전에 내보낸 파일에 전날
// 날짜가 붙었다 (2026-12-25 고침).
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function kstDate(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

// The server's name wins; the BFF forwards Content-Disposition since 2026-12-25.
// 서버가 정한 이름을 쓴다. BFF는 2026-12-25부터 Content-Disposition을 넘긴다.
export function filenameFromDisposition(header: string | null, count: number, now?: Date): string {
  const match = header?.match(/filename="([^"]+)"/);
  if (match) return match[1];
  const date = kstDate(now);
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
