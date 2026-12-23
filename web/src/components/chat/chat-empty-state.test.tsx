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
    // The shared medallion image; CSS sets the shown size (80px, 120px from sm).
    // 같이 쓰는 메달 이미지. 보이는 크기는 CSS가 정한다 (80px, sm부터 120px).
    expect(mascot.getAttribute("width")).toBe("160");
  });

  // New-chat medallion (운하 brief, 2026-12-23): the welcome page's gold-rimmed medallion,
  // dimmed a little in dark mode instead of the old rounded tile.
  // 새 채팅 메달 (운하 브리프, 2026-12-23): 첫 화면의 금테 메달. 어둠에서는 예전 둥근 타일
  // 대신 살짝 어둡게만 한다.
  it("shows the mascot in the gold-rimmed medallion", () => {
    const { container } = render(<ChatEmptyState />);
    const medallion = container.querySelector("[data-mascot-medallion]");
    expect(medallion?.className).toContain("rounded-full");
    expect(medallion?.className).toContain("border-medallion-rim/70");
    expect(medallion?.className).toContain("size-20");
    expect(medallion?.className).toContain("sm:size-[120px]");
    expect(screen.getByAltText("다정 마스코트").getAttribute("class")).toContain(
      "dark:brightness-[0.86]",
    );
  });

  it("spreads three ripple rings once, only with a mouse and motion allowed", () => {
    const { container } = render(<ChatEmptyState />);
    const ripple = container.querySelector("[data-ripple]");
    expect(ripple?.getAttribute("aria-hidden")).toBe("true");
    const rings = Array.from(container.querySelectorAll("[data-ripple-ring]"));
    expect(rings).toHaveLength(3);
    for (const ring of rings) {
      expect(ring.className).toContain("motion-safe:pointer-fine:animate-ripple-spread");
      // No bare animate class: touch screens and reduced motion keep the rings still.
      // 맨 animate 클래스가 없어야 터치·동작 줄이기에서 고리가 멈춰 있다.
      expect(ring.className.split(" ")).not.toContain("animate-ripple-spread");
    }
  });

  it("keeps the little scene flat without a fine pointer", () => {
    const { container } = render(<ChatEmptyState />);
    const scene = container.querySelector<HTMLElement>("[data-chat-scene]");
    expect(scene?.style.transform ?? "").toBe("");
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
