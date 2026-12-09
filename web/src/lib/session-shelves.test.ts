import { describe, expect, it } from "vitest";
import type { SessionSummary } from "@/lib/chat-types";
import { groupSessionsByShelf, shelfFor } from "./session-shelves";

// Local time, mid-afternoon on Wednesday 2026-12-09.
// 현지 시각 2026-12-09(수) 오후.
const now = new Date(2026, 11, 9, 15, 0);
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();

describe("shelfFor", () => {
  it.each([
    ["no message yet", null, "오늘"],
    ["earlier today", at(2026, 12, 9, 0), "오늘"],
    ["yesterday late at night (under 24h ago)", at(2026, 12, 8, 23), "어제"],
    ["yesterday morning", at(2026, 12, 8, 1), "어제"],
    ["2 days ago", at(2026, 12, 7), "지난 7일"],
    ["6 days ago", at(2026, 12, 3), "지난 7일"],
    ["7 days ago, same month", at(2026, 12, 2), "이번 달"],
    ["last month", at(2026, 11, 28), "이전"],
    ["same month last year", at(2025, 12, 1), "이전"],
  ])("%s → %s", (_case, lastMessageAt, label) => {
    expect(shelfFor(lastMessageAt, now)).toBe(label);
  });

  it("keeps a 6-day-old chat on 지난 7일 even across a month boundary", () => {
    expect(shelfFor(at(2026, 11, 28), new Date(2026, 11, 2, 9))).toBe("지난 7일");
  });
});

describe("groupSessionsByShelf", () => {
  const session = (id: string, lastMessageAt: string | null): SessionSummary => ({
    id,
    title: id,
    lastMessageAt,
    messageCount: 1,
  });

  it("groups in shelf order, keeps the API order inside a shelf and skips empty shelves", () => {
    const shelves = groupSessionsByShelf(
      [
        session("a", at(2026, 12, 9, 14)),
        session("b", at(2026, 12, 9, 9)),
        session("c", at(2026, 11, 1)),
        session("d", at(2026, 12, 7)),
      ],
      now,
    );
    expect(shelves.map((shelf) => [shelf.label, shelf.sessions.map((s) => s.id)])).toEqual([
      ["오늘", ["a", "b"]],
      ["지난 7일", ["d"]],
      ["이전", ["c"]],
    ]);
  });

  it("returns no shelves for no chats", () => {
    expect(groupSessionsByShelf([], now)).toEqual([]);
  });
});
