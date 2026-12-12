import { describe, expect, it } from "vitest";
import { filterSessionsByTitle } from "@/components/chat/session-sidebar";
import type { SessionSummary } from "@/lib/chat-types";

const session = (id: string, title: string): SessionSummary => ({
  id,
  title,
  lastMessageAt: null,
  messageCount: 1,
});

describe("filterSessionsByTitle (2026-12-13)", () => {
  const sessions = [session("a", "보이차 우리는 법"), session("b", "회비 정리"), session("c", "Tea Party 준비")];

  it("matches titles ignoring spaces and case", () => {
    expect(filterSessionsByTitle(sessions, "보이 차").map((s) => s.id)).toEqual(["a"]);
    expect(filterSessionsByTitle(sessions, "tea party").map((s) => s.id)).toEqual(["c"]);
  });

  it("keeps everything for an empty query and nothing for a miss", () => {
    expect(filterSessionsByTitle(sessions, "  ")).toBe(sessions);
    expect(filterSessionsByTitle(sessions, "없는 대화")).toEqual([]);
  });
});
