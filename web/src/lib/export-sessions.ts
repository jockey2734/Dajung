// Download my conversations, or the messages I picked in one, as a file
// (운하 결정 2026-12-19, 고르기 2027-01-01).
// 내 대화, 또는 대화 하나에서 고른 메시지를 파일로 내려받는다
// (운하 결정 2026-12-19, 고르기 2027-01-01).

// Today's date in Korea as YYYY-MM-DD. toISOString() alone is UTC, which named a
// file exported before 9 a.m. KST with yesterday's date (fixed 2026-12-25).
// 한국 날짜 YYYY-MM-DD. toISOString()만 쓰면 UTC라 오전 9시 전에 내보낸 파일에 전날
// 날짜가 붙었다 (2026-12-25 고침).
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function kstDate(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

// File formats of the 내보내기 pop-up, in the order 운하 gave (2027-01-01). Only a
// ready format can be picked; the others read 준비 중 until they are built.
// 내보내기 팝업의 파일 형식, 운하가 말한 순서 (2027-01-01). 준비된 형식만 고를 수 있고,
// 나머지는 만들 때까지 "준비 중"이라고 보인다.
export type ExportFormat = "docx" | "pdf" | "md";

export interface ExportFormatOption {
  id: ExportFormat;
  label: string;
  ready: boolean;
}

export const EXPORT_FORMATS: ExportFormatOption[] = [
  { id: "docx", label: "Word", ready: false },
  { id: "pdf", label: "PDF", ready: false },
  { id: "md", label: "Markdown", ready: true },
];

export const DEFAULT_EXPORT_FORMAT: ExportFormat = "md";

export function exportFormatLabel(format: ExportFormat): string {
  return EXPORT_FORMATS.find((option) => option.id === format)?.label ?? format;
}

// The server's name wins; the BFF forwards Content-Disposition since 2026-12-25.
// 서버가 정한 이름을 쓴다. BFF는 2026-12-25부터 Content-Disposition을 넘긴다.
export function filenameFromDisposition(header: string | null, count: number, now?: Date): string {
  const match = header?.match(/filename="([^"]+)"/);
  if (match) return match[1];
  const date = kstDate(now);
  return count === 1 ? `chat-${date}.md` : `dajung-chats-${date}.md`;
}

// Hands the response body to the browser as a file download.
// 응답 본문을 브라우저의 파일 내려받기로 넘긴다.
async function saveAsFile(res: Response, count: number): Promise<void> {
  if (!res.ok) throw new Error("export failed");
  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get("content-disposition"), count);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function downloadSessionsMarkdown(sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  const res = await fetch("/api/sessions/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_ids: sessionIds }),
  });
  await saveAsFile(res, sessionIds.length);
}

// Only the messages picked in one conversation, as one file in conversation order.
// 대화 하나에서 고른 메시지만, 대화 순서대로 파일 하나에 담는다.
export async function downloadPickedMessages(
  sessionId: string,
  messageIds: string[],
  format: ExportFormat = DEFAULT_EXPORT_FORMAT,
): Promise<void> {
  if (messageIds.length === 0) return;
  const res = await fetch(`/api/sessions/${sessionId}/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message_ids: messageIds, format }),
  });
  await saveAsFile(res, 1);
}
