import { describe, expect, it } from "vitest";
import { FEEDBACK_COMMENT_MAX, formatReason, parseReason } from "./feedback-reason";

describe("feedback reason", () => {
  it("round-trips picks and a note", () => {
    const comment = formatReason(["틀린 정보", "오래된 정보"], "  올해는 3만원 ");
    expect(comment).toBe("[틀린 정보, 오래된 정보] 올해는 3만원");
    expect(parseReason(comment)).toEqual({ picks: ["틀린 정보", "오래된 정보"], note: "올해는 3만원" });
  });

  it("keeps picks alone or a note alone", () => {
    expect(formatReason(["기타"], "")).toBe("[기타]");
    expect(formatReason([], "메모만")).toBe("메모만");
    expect(parseReason("메모만")).toEqual({ picks: [], note: "메모만" });
  });

  it("gives null when nothing was picked or written", () => {
    expect(formatReason([], "   ")).toBeNull();
    expect(parseReason(null)).toEqual({ picks: [], note: "" });
  });

  it("never exceeds the API cap", () => {
    expect(formatReason(["기타"], "가".repeat(600))?.length).toBe(FEEDBACK_COMMENT_MAX);
  });
});
