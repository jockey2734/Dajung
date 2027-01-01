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
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} onExport={noop} />,
    );
    expect(screen.getByText("새 채팅")).toBeInTheDocument();
  });

  it("collapses on toggle click and writes the preference to localStorage", async () => {
    const user = userEvent.setup();
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} onExport={noop} />,
    );
    await user.click(screen.getByLabelText("세션 사이드바 접기"));
    // The full list stays for the phone drawer but is hidden on wide screens.
    // 전체 목록은 휴대폰 서랍용으로 남지만 넓은 화면에선 숨는다.
    expect(screen.getByLabelText("대화 목록")).toHaveClass("sm:hidden");
    expect(screen.getByLabelText("세션 사이드바 펼치기")).toBeInTheDocument();
    expect(window.localStorage.getItem("dajung.sidebar")).toBe("collapsed");
  });

  it("starts collapsed when localStorage already says collapsed", () => {
    window.localStorage.setItem("dajung.sidebar", "collapsed");
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} onExport={noop} />,
    );
    expect(screen.getByLabelText("대화 목록")).toHaveClass("sm:hidden");
    expect(screen.getByLabelText("세션 사이드바 펼치기")).toBeInTheDocument();
  });

  it("expanding again writes 'expanded' back to localStorage", async () => {
    window.localStorage.setItem("dajung.sidebar", "collapsed");
    const user = userEvent.setup();
    render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} onExport={noop} />,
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
        onExport={noop}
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
        onExport={noop}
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
        onExport={noop}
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
        onExport={noop}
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

// 운하, 2027-01-01: the menu says 내보내기 and hands the conversation to the pop-up.
// 운하 2027-01-01: 메뉴는 "내보내기"이고, 대화를 팝업에 넘긴다.
describe("SessionSidebar export", () => {
  it("asks for the export pop-up with that conversation", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    render(
      <SessionSidebar
        sessions={SESSIONS}
        activeSessionId="s1"
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
        onExport={onExport}
      />,
    );
    await user.click(screen.getByLabelText("25-1 예산안 문의 메뉴"));
    expect(screen.queryByRole("menuitem", { name: /Markdown/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("menuitem", { name: "내보내기" }));
    await vi.waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
    expect(onExport).toHaveBeenCalledWith(SESSIONS[0]);
  });
});

describe("SessionSidebar bookshelf", () => {
  // Fake "now" so the shelves are stable.
  // 선반이 흔들리지 않게 "지금"을 고정한다.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 9, 15, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const shelved = [
    { id: "t", title: "오늘 대화", lastMessageAt: new Date(2026, 11, 9, 10).toISOString(), messageCount: 2 },
    { id: "y", title: "어제 대화", lastMessageAt: new Date(2026, 11, 8, 10).toISOString(), messageCount: 2 },
    { id: "o", title: "옛날 대화", lastMessageAt: new Date(2026, 9, 1, 10).toISOString(), messageCount: 2 },
  ];

  it("puts each chat on its dated shelf, under a shelf heading", () => {
    render(
      <SessionSidebar
        sessions={shelved}
        activeSessionId={null}
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
        onExport={noop}
      />,
    );
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "오늘",
      "어제",
      "이전",
    ]);
    expect(screen.getByRole("region", { name: "어제" })).toHaveTextContent("어제 대화");
    expect(screen.getByRole("region", { name: "이전" })).toHaveTextContent("옛날 대화");
  });

  it("marks the open chat as current and pulls it out a shade darker", () => {
    render(
      <SessionSidebar
        sessions={shelved}
        activeSessionId="y"
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
        onExport={noop}
      />,
    );
    const open = screen.getByText("어제 대화").closest("button");
    expect(open).toHaveAttribute("aria-current", "true");
    expect(open?.parentElement?.className).toContain("bg-shelf-active");
    const other = screen.getByText("오늘 대화").closest("button");
    expect(other).not.toHaveAttribute("aria-current");
    expect(other?.parentElement?.className).not.toContain("bg-shelf-active");
  });
});

describe("SessionSidebar empty", () => {
  it("shows the mascot empty state when there are no chats", () => {
    render(
      <SessionSidebar sessions={[]} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} onExport={noop} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("아직 대화가 없습니다");
  });

  // Phones (2026-12-09 mobile layout): the list is a drawer over the chat.
  // 휴대폰 (2026-12-09 모바일 배치): 목록은 대화 위 서랍이다.
  it("is an off-screen drawer on phones until opened", () => {
    const { rerender } = render(
      <SessionSidebar sessions={SESSIONS} activeSessionId={null} onSelect={noop} onNewChat={noop} onDelete={noop} onRename={noop} onExport={noop} />,
    );
    expect(screen.getByLabelText("대화 목록")).toHaveClass("-translate-x-full", "max-sm:invisible");
    rerender(
      <SessionSidebar
        sessions={SESSIONS}
        activeSessionId={null}
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
        onExport={noop}
        mobileOpen
        onMobileClose={noop}
      />,
    );
    expect(screen.getByLabelText("대화 목록")).toHaveClass("translate-x-0");
    expect(screen.getByLabelText("대화 목록")).not.toHaveClass("max-sm:invisible");
  });

  it("closes the drawer from its X button and from Escape", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(
      <SessionSidebar
        sessions={SESSIONS}
        activeSessionId={null}
        onSelect={noop}
        onNewChat={noop}
        onDelete={noop}
        onRename={noop}
        onExport={noop}
        mobileOpen
        onMobileClose={close}
      />,
    );
    await user.click(screen.getByLabelText("대화 목록 닫기"));
    await user.keyboard("{Escape}");
    expect(close).toHaveBeenCalledTimes(2);
  });
});
