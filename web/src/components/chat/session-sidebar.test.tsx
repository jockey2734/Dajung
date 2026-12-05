import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SessionSidebar } from "./session-sidebar";

const SESSIONS = [{ id: "s1", title: "25-1 예산안 문의", lastMessageAt: null, messageCount: 2 }];
const noop = () => {};

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("SessionSidebar collapse persistence (webapp-spec S4: localStorage `dajung.sidebar`)", () => {
  it("starts expanded when localStorage has no saved preference", () => {
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} />,
    );
    expect(screen.getByText("새 채팅")).toBeInTheDocument();
  });

  it("collapses on toggle click and writes the preference to localStorage", async () => {
    const user = userEvent.setup();
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} />,
    );
    await user.click(screen.getByLabelText("세션 사이드바 접기"));
    expect(screen.queryByText("새 채팅")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("dajung.sidebar")).toBe("collapsed");
  });

  it("starts collapsed when localStorage already says collapsed", () => {
    window.localStorage.setItem("dajung.sidebar", "collapsed");
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} />,
    );
    expect(screen.queryByText("새 채팅")).not.toBeInTheDocument();
    expect(screen.getByLabelText("세션 사이드바 펼치기")).toBeInTheDocument();
  });

  it("expanding again writes 'expanded' back to localStorage", async () => {
    window.localStorage.setItem("dajung.sidebar", "collapsed");
    const user = userEvent.setup();
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} />,
    );
    await user.click(screen.getByLabelText("세션 사이드바 펼치기"));
    expect(screen.getByText("새 채팅")).toBeInTheDocument();
    expect(window.localStorage.getItem("dajung.sidebar")).toBe("expanded");
  });
});

describe("SessionSidebar interactions", () => {
  // A chat whose answer is still being written is marked, so the user can leave it and
  // come back.
  // 답을 아직 쓰는 대화를 표시해, 다른 곳에 갔다가 돌아올 수 있게 한다.
  it("marks sessions whose answer is still being written", () => {
    render(
      <SessionSidebar
        sessions={[
          { ...SESSIONS[0], answering: true },
          { id: "s2", title: "끝난 대화", lastMessageAt: null, messageCount: 2 },
        ]}
        activeSessionId={null}
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
      />,
    );
    expect(screen.getAllByText("답변 중")).toHaveLength(1);
    expect(screen.getByText("25-1 예산안 문의").closest("button")).toHaveTextContent("답변 중");
  });

  it("calls onSelect with the session id when a row is clicked", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SessionSidebar
        sessions={SESSIONS}
        activeSessionId={null}
        onSelect={onSelect}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
      />,
    );
    await user.click(screen.getByText("25-1 예산안 문의"));
    expect(onSelect).toHaveBeenCalledWith("s1");
  });

  it("calls onNewChat when the + 새 채팅 button is clicked", async () => {
    const user = userEvent.setup();
    const onNewChat = vi.fn();
    render(
      <SessionSidebar
        sessions={SESSIONS}
        activeSessionId={null}
        onSelect={noop}
        onNewChat={onNewChat}
        onDelete={noop}
        onRename={noop}
      />,
    );
    await user.click(screen.getByText("새 채팅"));
    expect(onNewChat).toHaveBeenCalled();
  });
});

// 운하, 2026-12-05: a chat can be renamed from its menu.
// 운하 2026-12-05: 대화 메뉴에서 이름을 바꿀 수 있다.
describe("SessionSidebar rename", () => {
  function renderSidebar(onRename = vi.fn()) {
    render(
      <SessionSidebar
        sessions={SESSIONS}
        activeSessionId="s1"
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={onRename}
      />,
    );
    return onRename;
  }

  async function startRename(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByLabelText("25-1 예산안 문의 메뉴"));
    await user.click(await screen.findByRole("menuitem", { name: "이름 바꾸기" }));
    return screen.findByLabelText("대화 이름");
  }

  it("saves a new name on Enter", async () => {
    const user = userEvent.setup();
    const onRename = renderSidebar();
    const input = await startRename(user);
    expect(input).toHaveValue("25-1 예산안 문의");
    await user.clear(input);
    await user.type(input, "  예산 질문 모음  {Enter}");
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith("s1", "예산 질문 모음");
    expect(screen.queryByLabelText("대화 이름")).not.toBeInTheDocument();
  });

  it("saves when the field loses focus", async () => {
    const user = userEvent.setup();
    const onRename = renderSidebar();
    const input = await startRename(user);
    await user.clear(input);
    await user.type(input, "새 이름");
    await user.click(screen.getByText("새 채팅"));
    expect(onRename).toHaveBeenCalledWith("s1", "새 이름");
  });

  it("cancels on Escape", async () => {
    const user = userEvent.setup();
    const onRename = renderSidebar();
    const input = await startRename(user);
    await user.type(input, "바뀐 이름{Escape}");
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText("25-1 예산안 문의")).toBeInTheDocument();
  });

  it("does not send a blank or unchanged name", async () => {
    const user = userEvent.setup();
    const onRename = renderSidebar();
    let input = await startRename(user);
    await user.clear(input);
    await user.type(input, "   {Enter}");
    input = await startRename(user);
    await user.type(input, "{Enter}");
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText("25-1 예산안 문의")).toBeInTheDocument();
  });
});
