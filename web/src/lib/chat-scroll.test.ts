import { describe, expect, it } from "vitest";
import { onlyFeedbackChanged } from "@/lib/chat-scroll";
import type { ChatMessage } from "@/lib/chat-types";

const question: ChatMessage = { id: "u1", role: "user", content: "테스트 질문", status: "done" };
const answer: ChatMessage = {
  id: "a1",
  role: "assistant",
  content: "테스트 답 [1]",
  status: "done",
  myFeedback: null,
  citationFeedbackMarkers: [],
};

describe("onlyFeedbackChanged (2026-12-24)", () => {
  it("is true for a 안 맞아요 or 👍/👎 mark on one answer", () => {
    const before = [question, answer];
    expect(onlyFeedbackChanged(before, [question, { ...answer, citationFeedbackMarkers: [1] }])).toBe(true);
    expect(onlyFeedbackChanged(before, [question, { ...answer, myFeedback: 1 }])).toBe(true);
  });

  it("is false when content, chips or the list itself change", () => {
    const before = [question, answer];
    expect(onlyFeedbackChanged(before, [question, { ...answer, content: "테스트 답 [1] 더" }])).toBe(false);
    expect(onlyFeedbackChanged(before, [question, { ...answer, followUps: ["테스트"] }])).toBe(false);
    expect(onlyFeedbackChanged(before, [question])).toBe(false);
    expect(onlyFeedbackChanged(before, [question, { ...answer, id: "a2" }])).toBe(false);
  });

  it("is false when a mark comes with another change", () => {
    expect(
      onlyFeedbackChanged([question, answer], [question, { ...answer, myFeedback: 1, status: "error" }]),
    ).toBe(false);
  });
});
