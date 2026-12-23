import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChatMessage } from "@/lib/chat-types";

// The page's data comes from useChatStream; the test swaps in plain values.
// 페이지 데이터는 useChatStream에서 온다 — 테스트는 단순 값으로 바꿔 넣는다.
const stream = vi.hoisted(() => ({ messages: [] as unknown[] }));

vi.mock("@/lib/use-chat-stream", () => ({
  useChatStream: () => ({
    sessions: [],
    activeSessionId: null,
    messages: stream.messages,
    ragLabel: null,
    ragStage: null,
    attachments: [],
    remaining: null,
    isStreaming: false,
    selectSession: vi.fn(),
    newChat: vi.fn(),
    deleteSession: vi.fn(),
    renameSession: vi.fn(),
    uploadFiles: vi.fn(),
    removeAttachment: vi.fn(),
    sendMessage: vi.fn(),
    retry: vi.fn(),
    setFeedback: vi.fn(),
    acceptOffer: vi.fn(),
  }),
}));
// Consent not done keeps the first-use tutorial out of these layout tests.
// 동의 전으로 두어 첫 사용 튜토리얼이 이 배치 테스트에 끼지 않게 한다.
vi.mock("@/lib/role-context", () => ({
  useRole: () => "owner",
  useMemoryEnabled: () => true,
  useConsented: () => false,
}));
vi.mock("@/components/chat/message-list", () => ({
  MessageList: () => <div data-testid="message-list" />,
}));

const { default: ChatPage } = await import("./page");

beforeAll(() => {
  // jsdom has no layout, so scrollIntoView is missing.
  // jsdom엔 레이아웃이 없어 scrollIntoView가 없다.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  stream.messages = [];
});

const firstMessage = { id: "m1", role: "user", content: "녹차 온도?" } as unknown as ChatMessage;

describe("ChatPage empty screen (option a: composer in the middle until the first message)", () => {
  it("puts the composer between the greeting and the examples while empty", () => {
    render(<ChatPage />);
    const greeting = screen.getByRole("heading", { name: "오늘은 무엇이 궁금하세요?" });
    const input = screen.getByPlaceholderText("질문을 입력하세요");
    const example = screen.getByText("녹차는 몇 도 물에 우려요?");
    expect(greeting.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.compareDocumentPosition(example) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the same composer, with its typed text, when messages arrive", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ChatPage />);
    const input = screen.getByPlaceholderText("질문을 입력하세요");
    await user.type(input, "다음 질문");

    stream.messages = [firstMessage];
    rerender(<ChatPage />);

    expect(screen.getByTestId("message-list")).toBeInTheDocument();
    expect(screen.queryByText("녹차는 몇 도 물에 우려요?")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("질문을 입력하세요")).toBe(input);
    expect(input).toHaveValue("다음 질문");
  });
});

describe("ChatPage scrolling (2026-12-24)", () => {
  const answer = {
    id: "a1",
    role: "assistant",
    content: "테스트 답 [1]",
    status: "done",
    citationFeedbackMarkers: [],
  } as unknown as ChatMessage;

  it("follows new content to the bottom but stays put for a 안 맞아요 mark", () => {
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    stream.messages = [firstMessage, answer];
    const { rerender } = render(<ChatPage />);
    const before = scroll.mock.calls.length;

    stream.messages = [firstMessage, { ...answer, citationFeedbackMarkers: [1] }];
    rerender(<ChatPage />);
    expect(scroll.mock.calls.length).toBe(before);

    stream.messages = [firstMessage, { ...answer, citationFeedbackMarkers: [1], followUps: ["테스트"] }];
    rerender(<ChatPage />);
    expect(scroll.mock.calls.length).toBe(before + 1);
  });
});
