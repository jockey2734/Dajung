import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MessageList } from "@/components/chat/message-list";
import type { ChatMessage } from "@/lib/chat-types";

afterEach(cleanup);

function doneAnswer(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "real-id-1",
    role: "assistant",
    content: "학기당 2만원입니다 [1]",
    status: "done",
    route: "knowledge_query",
    myFeedback: null,
    createdAt: new Date().toISOString(),
    followUps: ["회비는 어떻게 내나요?", "회비를 안 내면 어떻게 되나요?"],
    ...overrides,
  };
}

describe("follow-up question chips", () => {
  it("shows the chips under a done answer and fills the composer on click", async () => {
    const user = userEvent.setup();
    const onFollowUp = vi.fn();
    render(
      <MessageList
        messages={[doneAnswer()]}
        onFeedback={vi.fn()}
        onFollowUp={onFollowUp}
      />,
    );

    expect(screen.getByText("이어서 물어보기")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "회비는 어떻게 내나요?" }));
    expect(onFollowUp).toHaveBeenCalledWith("회비는 어떻게 내나요?");
    expect(onFollowUp).toHaveBeenCalledTimes(1);
  });

  it("renders nothing while streaming or when there are no questions", () => {
    const { rerender } = render(
      <MessageList messages={[doneAnswer({ status: "streaming", followUps: [] })]} onFollowUp={vi.fn()} />,
    );
    expect(screen.queryByText("이어서 물어보기")).not.toBeInTheDocument();

    rerender(<MessageList messages={[doneAnswer({ followUps: undefined })]} onFollowUp={vi.fn()} />);
    expect(screen.queryByText("이어서 물어보기")).not.toBeInTheDocument();
  });

  it("does not show chips without a follow-up handler", () => {
    render(<MessageList messages={[doneAnswer()]} />);
    expect(screen.queryByRole("button", { name: "회비는 어떻게 내나요?" })).not.toBeInTheDocument();
  });
});
