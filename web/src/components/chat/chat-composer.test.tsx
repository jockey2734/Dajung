import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RoleProvider } from "@/lib/role-context";
import { ChatComposer } from "./chat-composer";

afterEach(() => {
  cleanup();
});

const noop = () => {};

describe("ChatComposer", () => {
  it("shows the daily remaining count (webapp-spec S4: 남은 일일 횟수 표시)", () => {
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={7} onSend={noop} />,
    );
    expect(screen.getByText("오늘 남은 질문 7회")).toBeInTheDocument();
  });

  it("shows no count until the server has said one (no made-up 20)", () => {
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={undefined} onSend={noop} />,
    );
    expect(screen.queryByText(/오늘 남은 질문|질문 제한 없음/)).not.toBeInTheDocument();
  });

  it("shows the memory state as a link to 내 정보, and says when the count refills", () => {
    render(
      <RoleProvider role="member" memoryEnabled={false}>
        <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={3} onSend={noop} />
      </RoleProvider>,
    );
    expect(screen.getByRole("link", { name: "개인 메모리 꺼짐" })).toHaveAttribute("href", "/me");
    expect(screen.getByText("· 자정에 다시 채워짐", { exact: false })).toBeInTheDocument();
  });

  it("hides the memory state when it is unknown", () => {
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={3} onSend={noop} />,
    );
    expect(screen.queryByRole("link", { name: /개인 메모리/ })).not.toBeInTheDocument();
  });

  it("says there is no limit when remaining is null (owner account)", () => {
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={null} onSend={noop} />,
    );
    expect(screen.getByText("질문 제한 없음")).toBeInTheDocument();
    expect(screen.queryByText(/오늘 남은 질문/)).not.toBeInTheDocument();
  });

  it("sends trimmed text and clears the input on Enter", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={20} onSend={onSend} />,
    );
    const textarea = screen.getByPlaceholderText("질문을 입력하세요");
    await user.type(textarea, "  안녕하세요  {enter}");
    expect(onSend).toHaveBeenCalledWith("안녕하세요");
    expect(textarea).toHaveValue("");
  });

  it("does not send on Shift+Enter", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={20} onSend={onSend} />,
    );
    const textarea = screen.getByPlaceholderText("질문을 입력하세요");
    await user.type(textarea, "첫줄{Shift>}{enter}{/Shift}둘째줄");
    expect(onSend).not.toHaveBeenCalled();
    expect(textarea).toHaveValue("첫줄\n둘째줄");
  });

  it("renders attachment chips and removes one on X click", async () => {
    const user = userEvent.setup();
    const onRemoveAttachment = vi.fn();
    render(
      <ChatComposer
        attachments={[{ id: "a1", name: "handover.pdf", chars: 500, parseStatus: "parsed" }]}
        onAttach={noop}
        onRemoveAttachment={onRemoveAttachment}
        remaining={20}
        onSend={noop}
      />,
    );
    expect(screen.getByText("handover.pdf")).toBeInTheDocument();
    await user.click(screen.getByLabelText("handover.pdf 제거"));
    expect(onRemoveAttachment).toHaveBeenCalledWith("a1");
  });

  // While this chat's answer is being written the user can still type the next
  // question; only sending waits (other chats and a new chat are free).
  // 이 대화의 답을 쓰는 동안에도 다음 질문은 입력할 수 있고, 보내기만 기다린다
  // (다른 대화와 새 채팅은 자유).
  it("keeps typing open but holds sending while this chat is answering (busy)", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(
      <ChatComposer
        attachments={[]}
        onAttach={noop}
        onRemoveAttachment={noop}
        remaining={20}
        busy
        onSend={onSend}
      />,
    );
    const input = screen.getByPlaceholderText("질문을 입력하세요");
    expect(input).toBeEnabled();
    await user.type(input, "다음 질문{Enter}");
    expect(input).toHaveValue("다음 질문");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByLabelText("전송")).toBeDisabled();
    expect(screen.getByText(/앞 질문에 답하는 중이에요/)).toBeInTheDocument();
  });

  it("shows no busy hint when idle", () => {
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={20} onSend={noop} />,
    );
    expect(screen.queryByText(/앞 질문에 답하는 중이에요/)).not.toBeInTheDocument();
  });
});

describe("ChatComposer for normal members (ADR-034)", () => {
  it("offers the attach button by default", () => {
    render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={5} onSend={noop} />,
    );
    expect(screen.getByRole("button", { name: "파일 첨부" })).toBeInTheDocument();
  });

  it("hides the attach button when uploads are not allowed", () => {
    render(
      <ChatComposer
        attachments={[]}
        onAttach={noop}
        onRemoveAttachment={noop}
        remaining={5}
        onSend={noop}
        canAttach={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "파일 첨부" })).not.toBeInTheDocument();
    expect(screen.getByText("오늘 남은 질문 5회")).toBeInTheDocument();
  });
});

describe("ChatComposer pictures for members (ADR-034, 2026-12-10)", () => {
  it("offers a picture-only button that accepts JPG and PNG", () => {
    const { container } = render(
      <ChatComposer
        attachments={[]}
        onAttach={noop}
        onRemoveAttachment={noop}
        remaining={5}
        onSend={noop}
        picturesOnly
      />,
    );
    expect(screen.getByRole("button", { name: "사진 첨부" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "파일 첨부" })).not.toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toHaveAttribute(
      "accept",
      "image/jpeg,image/png",
    );
  });

  it("holds sending while a picture is still being read", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(
      <ChatComposer
        attachments={[]}
        onAttach={noop}
        onRemoveAttachment={noop}
        remaining={5}
        onSend={onSend}
        attaching
      />,
    );
    await user.type(screen.getByRole("textbox"), "이 봉지 뭐라고 써 있어?{Enter}");

    expect(screen.getByRole("status")).toHaveTextContent("첨부 준비 중");
    expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();
    expect(onSend).not.toHaveBeenCalled();
  });
});

// 운하 2026-12-15: no full-width divider; the input is a floating 18px card.
// 운하 2026-12-15: 전체 폭 구분선 없이 입력창은 떠 있는 18px 카드.
describe("ChatComposer floating card (2026-12-15)", () => {
  it("drops the top divider and rounds the input card", () => {
    const { container } = render(
      <ChatComposer attachments={[]} onAttach={noop} onRemoveAttachment={noop} remaining={7} onSend={noop} />,
    );
    expect(container.firstElementChild).not.toHaveClass("border-t");
    expect(container.querySelector("[data-composer-card]")).toHaveClass("rounded-[18px]");
  });
});
