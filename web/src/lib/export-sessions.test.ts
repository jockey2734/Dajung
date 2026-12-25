import { describe, expect, it } from "vitest";

import { filenameFromDisposition, kstDate } from "@/lib/export-sessions";

// Export file names use the Korean date (fixed 2026-12-25).
// 내보내기 파일 이름은 한국 날짜를 쓴다 (2026-12-25 고침).
describe("chat export file names", () => {
  it("uses the Korean date, not UTC, before 9 a.m. KST", () => {
    const earlyMorningKst = new Date("2026-12-25T23:30:00Z");
    expect(kstDate(earlyMorningKst)).toBe("2026-12-26");
    expect(filenameFromDisposition(null, 1, earlyMorningKst)).toBe("chat-2026-12-26.md");
    expect(filenameFromDisposition(null, 3, earlyMorningKst)).toBe("dajung-chats-2026-12-26.md");
  });

  it("prefers the name the server sent", () => {
    expect(filenameFromDisposition('attachment; filename="chat-2026-12-25.md"', 1)).toBe("chat-2026-12-25.md");
  });
});
