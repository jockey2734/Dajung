import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChatMessage, MessagePickControls, SessionSummary } from "@/lib/chat-types";

// The page's data comes from useChatStream; the test swaps in plain values.
// 페이지 데이터는 useChatStream에서 온다 — 테스트는 단순 값으로 바꿔 넣는다.
const stream = vi.hoisted(() => ({
  messages: [] as unknown[],
  sessions: [] as unknown[],
  activeSessionId: null as string | null,
}));
const downloads = vi.hoisted(() => ({ whole: vi.fn(), picked: vi.fn() }));

vi.mock("@/lib/use-chat-stream", () => ({
  useChatStream: () => ({
    sessions: stream.sessions,
    activeSessionId: stream.activeSessionId,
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
// While picking, the stand-in list offers one button that picks message m1.
// 고르는 동안 대역 목록은 m1 메시지를 고르는 버튼 하나를 내놓는다.
vi.mock("@/components/chat/message-list", () => ({
  MessageList: ({ pick }: { pick?: MessagePickControls }) => (
    <div data-testid="message-list">
      {pick && (
        <button type="button" onClick={() => pick.onToggle("m1")}>
          m1 고르기
        </button>
      )}
    </div>
  ),
}));
vi.mock("@/lib/export-sessions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/export-sessions")>()),
  downloadSessions: downloads.whole,
  downloadPickedMessages: downloads.picked,
}));
vi.mock("@/components/shell/toast-provider", () => ({ flashToast: vi.fn() }));

const { default: ChatPage } = await import("./page");

beforeAll(() => {
  // jsdom has no layout, so scrollIntoView is missing.
  // jsdom엔 레이아웃이 없어 scrollIntoView가 없다.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  stream.messages = [];
  stream.sessions = [];
  stream.activeSessionId = null;
  downloads.whole.mockReset();
  downloads.picked.mockReset();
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

// 운하, 2027-01-01: 내보내기 opens a pop-up; "메시지 골라서" turns the chat into a pick
// mode with 전체 선택 · 취소 · 저장 where the composer was.
// 운하 2027-01-01: 내보내기는 팝업을 열고, "메시지 골라서"는 대화창을 고르기 상태로 바꿔
// 입력창 자리에 전체 선택 · 취소 · 저장을 놓는다.
describe("ChatPage export (2027-01-01)", () => {
  const session: SessionSummary = { id: "s1", title: "테스트 대화", lastMessageAt: null, messageCount: 2 };

  function openChat() {
    stream.sessions = [session];
    stream.activeSessionId = "s1";
    stream.messages = [firstMessage];
    return render(<ChatPage />);
  }

  async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByLabelText("테스트 대화 메뉴"));
    await user.click(await screen.findByRole("menuitem", { name: "내보내기" }));
    return screen.findByRole("dialog", { name: "내보내기" });
  }

  async function startPicking(user: ReturnType<typeof userEvent.setup>) {
    await openDialog(user);
    await user.click(screen.getByRole("radio", { name: /메시지 골라서/ }));
    await user.click(screen.getByRole("button", { name: "메시지 고르기" }));
    return screen.findByRole("region", { name: "내보낼 메시지 고르기" });
  }

  it("exports the whole conversation from the pop-up", async () => {
    const user = userEvent.setup();
    downloads.whole.mockResolvedValue(undefined);
    openChat();
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: "내보내기" }));
    expect(downloads.whole).toHaveBeenCalledWith(["s1"], "docx");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("region", { name: "내보낼 메시지 고르기" })).not.toBeInTheDocument();
  });

  it("swaps the composer for the pick bar, keeping what was typed, and 취소 brings it back", async () => {
    const user = userEvent.setup();
    openChat();
    const input = screen.getByPlaceholderText("질문을 입력하세요");
    await user.type(input, "쓰던 질문");

    const bar = await startPicking(user);
    await vi.waitFor(() => expect(bar).toHaveFocus());
    expect(input.closest(".hidden")).not.toBeNull();
    expect(screen.getByText("0개 선택됨")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("region", { name: "내보낼 메시지 고르기" })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("질문을 입력하세요")).toBe(input);
    expect(input).toHaveValue("쓰던 질문");
    expect(input.closest(".hidden")).toBeNull();
  });

  it("saves only the picked messages and then leaves the pick mode", async () => {
    const user = userEvent.setup();
    downloads.picked.mockResolvedValue(undefined);
    openChat();
    await startPicking(user);
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "m1 고르기" }));
    expect(screen.getByText("1개 선택됨")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "저장" }));

    expect(downloads.picked).toHaveBeenCalledWith("s1", ["m1"], "docx");
    await vi.waitFor(() =>
      expect(screen.queryByRole("region", { name: "내보낼 메시지 고르기" })).not.toBeInTheDocument(),
    );
  });

  it("selects everything, then offers to clear it", async () => {
    const user = userEvent.setup();
    openChat();
    await startPicking(user);
    await user.click(screen.getByRole("button", { name: "전체 선택" }));
    expect(screen.getByText("1개 선택됨")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "전체 해제" }));
    expect(screen.getByText("0개 선택됨")).toBeInTheDocument();
  });

  it("stays in the pick mode with the picks when saving fails", async () => {
    const user = userEvent.setup();
    downloads.picked.mockRejectedValue(new Error("export failed"));
    openChat();
    await startPicking(user);
    await user.click(screen.getByRole("button", { name: "m1 고르기" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "저장" })).toBeEnabled());
    expect(screen.getByText("1개 선택됨")).toBeInTheDocument();
  });

  it("ends the picking on Escape and when another conversation opens", async () => {
    const user = userEvent.setup();
    const { rerender } = openChat();
    await startPicking(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "내보낼 메시지 고르기" })).not.toBeInTheDocument();

    await startPicking(user);
    stream.activeSessionId = "s2";
    rerender(<ChatPage />);
    expect(screen.queryByRole("region", { name: "내보낼 메시지 고르기" })).not.toBeInTheDocument();
    stream.activeSessionId = "s1";
    rerender(<ChatPage />);
    expect(screen.queryByRole("region", { name: "내보낼 메시지 고르기" })).not.toBeInTheDocument();
  });
});
