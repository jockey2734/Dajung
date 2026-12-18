import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CitationBadge } from "@/components/chat/citation-badge";
import { SourceChips } from "@/components/chat/source-chips";
import { MessageList } from "@/components/chat/message-list";
import type { ChatMessage, DocCitation } from "@/lib/chat-types";

const C1: DocCitation = {
  kind: "doc",
  marker: 1,
  source_file: "회비.md",
  locator: "2절",
  category: "규칙",
  semester: "2026-1",
  snippet: "학기당 2만원",
};
const C2: DocCitation = { ...C1, marker: 2, locator: "3절", snippet: "계좌 안내" };

afterEach(cleanup);

describe("citation 안 맞아요 toggle", () => {
  it("shows a toggle in the citation badge card and reflects the marked state", async () => {
    const onMarkWrong = vi.fn();
    const { rerender } = render(
      <CitationBadge citation={C1} markedWrong={false} onMarkWrong={onMarkWrong} />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });

    const toggle = await screen.findByRole("button", { name: "안 맞아요" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(onMarkWrong).toHaveBeenCalledTimes(1);

    rerender(<CitationBadge citation={C1} markedWrong onMarkWrong={onMarkWrong} />);
    expect(screen.getByRole("button", { name: "안 맞아요 표시함" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("puts one toggle per citation row in the source chip card", async () => {
    const onToggle = vi.fn();
    render(
      <SourceChips
        citations={[C1, C2]}
        citationFeedback={{ marked: [2], onToggle }}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: /출처 \[1\]\[2\] 회비\.md/ }), {
      pointerType: "touch",
    });

    const toggles = await screen.findAllByRole("button", { name: /안 맞아요/ });
    expect(toggles).toHaveLength(2);
    expect(toggles[0]).toHaveAccessibleName("안 맞아요");
    expect(toggles[0]).toHaveAttribute("aria-pressed", "false");
    expect(toggles[1]).toHaveAccessibleName("안 맞아요 표시함");
    expect(toggles[1]).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(toggles[0]);
    expect(onToggle).toHaveBeenCalledWith(1);
  });

  it("passes the answer id and marker from MessageList, and hides it for turn-local ids", async () => {
    const onCitationFeedback = vi.fn();
    const message: ChatMessage = {
      id: "real-id-1",
      role: "assistant",
      content: "답변입니다 [1]",
      status: "done",
      myFeedback: null,
      citations: [C1],
      citationFeedbackMarkers: [],
    };
    render(<MessageList messages={[message]} onCitationFeedback={onCitationFeedback} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    fireEvent.click(await screen.findByRole("button", { name: "안 맞아요" }));
    expect(onCitationFeedback).toHaveBeenCalledWith("real-id-1", 1);
    cleanup();

    render(
      <MessageList
        messages={[{ ...message, id: "turn-1-assistant" }]}
        onCitationFeedback={onCitationFeedback}
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "[1]" }), { pointerType: "touch" });
    await screen.findByText("학기당 2만원");
    expect(screen.queryByRole("button", { name: /안 맞아요/ })).not.toBeInTheDocument();
  });
});
