import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RoleProvider } from "@/lib/role-context";
import { TUTORIAL_KEY, TUTORIAL_SKIP_TOAST } from "@/lib/tutorial";
import type { Role } from "@/types/admin";

// motion caches useReducedMotion, so the tests set it directly.
// motion은 useReducedMotion 값을 캐시하므로 테스트에서 직접 정한다.
const motion = vi.hoisted(() => ({ reduce: true }));
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => motion.reduce,
}));

const { FirstUseTutorial } = await import("./first-use-tutorial");

function setup({
  role = "staff" as Role | null,
  consented = true,
  emptyChat = true,
}: { role?: Role | null; consented?: boolean; emptyChat?: boolean } = {}) {
  const onPick = vi.fn();
  const onSend = vi.fn();
  render(
    <RoleProvider role={role} consented={consented}>
      <div data-tutorial="ask examples">
        <button type="button" onClick={() => onPick("녹차")}>
          녹차는 몇 도 물에 우려요?
        </button>
      </div>
      <FirstUseTutorial emptyChat={emptyChat} />
    </RoleProvider>,
  );
  act(() => {
    vi.advanceTimersByTime(700);
  });
  return { onPick, onSend };
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  motion.reduce = true;
  window.history.replaceState(null, "", "/chat");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("FirstUseTutorial (운하 brief, 2026-12-23)", () => {
  it("opens on an empty chat after consent, as a named dialog with the step count", () => {
    setup();
    const dialog = screen.getByRole("dialog", { name: /튜토리얼/ });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent("1 / 6");
    expect(dialog).toHaveTextContent("차 지식부터 운영 규칙");
    // Focus moves into the dialog.
    // 초점이 대화 상자 안으로 들어온다.
    expect(screen.getByRole("button", { name: "다음" })).toHaveFocus();
  });

  it("waits while the consent sheet is open, and on a chat with messages", () => {
    setup({ consented: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    cleanup();
    setup({ emptyChat: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stays away on a device that has seen it, but opens for /chat?tutorial=1", () => {
    window.localStorage.setItem(TUTORIAL_KEY, "skipped");
    setup();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    cleanup();
    window.history.replaceState(null, "", "/chat?tutorial=1");
    setup();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("skips with the big button: remembers it and says where to replay", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(TUTORIAL_KEY)).toBe("skipped");
    expect(window.sessionStorage.getItem("dajung.toast")).toBe(TUTORIAL_SKIP_TOAST);
  });

  it("skips with Esc", () => {
    setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(TUTORIAL_KEY)).toBe("skipped");
  });

  it("lets the user try an example question without sending anything", () => {
    const { onPick, onSend } = setup();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("예시 질문을 하나 눌러 볼까요?");
    fireEvent.click(screen.getByText("녹차는 몇 도 물에 우려요?"));
    expect(onPick).toHaveBeenCalledWith("녹차");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("지금은 보내지 않아도 돼요.");
  });

  it("walks 집행부 through 정보·활동 and ends at 이용 안내", () => {
    setup();
    const next = () => fireEvent.click(screen.getByRole("button", { name: "다음" }));
    next();
    next();
    next();
    expect(screen.getByRole("dialog")).toHaveTextContent("정보와 활동은 집행부 모두가 함께 채우는 페이지예요.");
    next();
    next();
    expect(screen.getByRole("dialog")).toHaveTextContent("6 / 6");
    const toGuide = screen.getByRole("link", { name: "이용 안내 보러 가기" });
    expect(toGuide).toHaveAttribute("href", "/guide");
    fireEvent.click(toGuide);
    expect(window.localStorage.getItem(TUTORIAL_KEY)).toBe("done");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("gives members five steps without the 정보·활동 step", () => {
    setup({ role: "member" });
    expect(screen.getByRole("dialog")).toHaveTextContent("1 / 5");
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("5 / 5");
    expect(screen.getByRole("button", { name: "바로 채팅하기" })).toBeInTheDocument();
  });

  it("types the line out; 다음 first shows the rest, then moves on", () => {
    motion.reduce = false;
    setup();
    // Typed letters are plain text; the rest waits in an invisible span (keeps the size).
    // 친 글자는 그냥 글이고, 나머지는 보이지 않는 span에서 기다린다(크기를 지킨다).
    const rest = () => document.querySelector("[data-tutorial-text] .invisible")?.textContent ?? "";
    const shown = () =>
      (document.querySelector("[data-tutorial-text]")?.textContent ?? "").slice(0, -rest().length || undefined);
    expect(rest().length).toBeGreaterThan(50);
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("1 / 6");
    expect(rest()).toBe("");
    expect(shown()).toContain("근거와 함께 답해 드려요.");
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("2 / 6");
  });
});
