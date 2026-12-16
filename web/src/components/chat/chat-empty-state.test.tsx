import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatEmptyState, ChatExampleList } from "./chat-empty-state";

afterEach(() => {
  cleanup();
});

describe("ChatEmptyState (webapp-spec S12)", () => {
  it("renders the large mascot image, not the placeholder emoji (webapp-spec S17)", () => {
    render(<ChatEmptyState />);
    const mascot = screen.getByAltText("다정 마스코트");
    expect(mascot.tagName).toBe("IMG");
    // The 512px source keeps the bigger mascot sharp.
    // 512px 원본이라 큰 마스코트도 선명하다.
    expect(mascot.getAttribute("src")).toBe("/icons/mascot-512.png");
    expect(mascot.getAttribute("width")).toBe("120");
  });

  // Dark mode (운하 brief, 2026-12-16): the cream square softens into a dimmed, rounded
  // tile only in dark; light keeps the plain image.
  // 다크 모드 (운하 브리프, 2026-12-16): 크림 사각형은 어둠에서만 둥글고 어두운 타일이 된다.
  it("softens the mascot tile only in dark mode", () => {
    render(<ChatEmptyState />);
    const classes = screen.getByAltText("다정 마스코트").getAttribute("class")?.split(" ") ?? [];
    expect(classes).toEqual(expect.arrayContaining(["dark:rounded-[22px]", "dark:brightness-[0.86]"]));
    expect(classes.filter((c) => !c.startsWith("dark:") && /rounded|brightness/.test(c))).toEqual([]);
  });

  it("greets with a heading and names the topics chat can answer", () => {
    render(<ChatEmptyState />);
    expect(screen.getByRole("heading", { name: "오늘은 무엇이 궁금하세요?" })).toBeInTheDocument();
    expect(
      screen.getByText("다정 AI에게 지식·인수인계·커피·차 등에 관해 질문을 해보세요."),
    ).toBeInTheDocument();
  });

  it("does not promise pantry answers: chat never reads 찻장 (inventory is MVP3)", () => {
    render(<ChatEmptyState />);
    expect(screen.queryByText(/찻장/)).not.toBeInTheDocument();
  });
});

describe("ChatExampleList (webapp-spec S12)", () => {
  it("lists 3 examples top to bottom, each with its topic label", () => {
    render(<ChatExampleList onPickExample={vi.fn()} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "차 지식녹차는 몇 도 물에 우려요?",
      "인수인계총무 인수인계 때 계좌·비품 뭘 넘겨야 해요?",
      "동아리다정은 어떤 동아리예요?",
    ]);
  });

  it("calls onPickExample with the question text only, not the label", async () => {
    const user = userEvent.setup();
    const onPickExample = vi.fn();
    render(<ChatExampleList onPickExample={onPickExample} />);
    await user.click(screen.getByText("다정은 어떤 동아리예요?"));
    expect(onPickExample).toHaveBeenCalledWith("다정은 어떤 동아리예요?");
  });
});

describe("Chat empty screen for normal members (ADR-034)", () => {
  it("says answers come from general knowledge", () => {
    render(<ChatEmptyState member />);
    expect(screen.getByText(/차·커피·도구 정리 자료와 동아리 기본 정보로 답/)).toBeInTheDocument();
  });

  it("drops the club-material examples", () => {
    render(<ChatExampleList member onPickExample={vi.fn()} />);
    expect(screen.getByText("녹차는 몇 도 물에 우려요?")).toBeInTheDocument();
    expect(screen.queryByText("총무 인수인계 때 계좌·비품 뭘 넘겨야 해요?")).not.toBeInTheDocument();
    expect(screen.queryByText("다정은 어떤 동아리예요?")).not.toBeInTheDocument();
  });
});
