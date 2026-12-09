import type { SessionSummary } from "@/lib/chat-types";

// The chat list reads like a bookshelf: chats are grouped onto dated shelves.
// Boundaries are local calendar days, so "어제" means yesterday on the wall
// clock, not 24–48 hours ago.
// 대화 목록은 책장처럼 날짜 선반에 묶인다. 경계는 현지 달력 날짜라 "어제"는
// 24–48시간 전이 아니라 달력상 어제다.
export type ShelfLabel = "오늘" | "어제" | "지난 7일" | "이번 달" | "이전";

export interface Shelf {
  label: ShelfLabel;
  sessions: SessionSummary[];
}

const ORDER: ShelfLabel[] = ["오늘", "어제", "지난 7일", "이번 달", "이전"];

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function shelfFor(lastMessageAt: string | null, now: Date = new Date()): ShelfLabel {
  // A chat with no message yet was just created: it belongs on today's shelf.
  // 메시지가 아직 없는 대화는 방금 만든 것이라 오늘 선반에 둔다.
  if (!lastMessageAt) return "오늘";
  const then = new Date(lastMessageAt);
  const days = Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000);
  if (days <= 0) return "오늘";
  if (days === 1) return "어제";
  if (days < 7) return "지난 7일";
  if (then.getFullYear() === now.getFullYear() && then.getMonth() === now.getMonth()) {
    return "이번 달";
  }
  return "이전";
}

// Keeps the incoming order inside each shelf (the API sends newest first) and
// drops empty shelves.
// 선반 안에서는 받은 순서(API가 최신순으로 보냄)를 지키고, 빈 선반은 뺀다.
export function groupSessionsByShelf(sessions: SessionSummary[], now: Date = new Date()): Shelf[] {
  const byLabel = new Map<ShelfLabel, SessionSummary[]>();
  for (const session of sessions) {
    const label = shelfFor(session.lastMessageAt, now);
    byLabel.set(label, [...(byLabel.get(label) ?? []), session]);
  }
  return ORDER.filter((label) => byLabel.has(label)).map((label) => ({
    label,
    sessions: byLabel.get(label) ?? [],
  }));
}
