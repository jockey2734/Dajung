import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatEmptyState } from "./chat-empty-state";

afterEach(() => {
  cleanup();
});

describe("ChatEmptyState (webapp-spec S12)", () => {
  it("renders the real mascot image, not the placeholder emoji (webapp-spec S17)", () => {
    render(<ChatEmptyState show onPickExample={vi.fn()} />);
    const mascot = screen.getByAltText("다정 마스코트");
    expect(mascot.tagName).toBe("IMG");
  });

  it("renders 3 example cards when show is true", () => {
    render(<ChatEmptyState show onPickExample={vi.fn()} />);
    expect(screen.getByText("녹차는 몇 도 물에 우려요?")).toBeInTheDocument();
    expect(screen.getByText("총무 인수인계 때 계좌·비품 뭘 넘겨야 해요?")).toBeInTheDocument();
    expect(screen.getByText("다정은 어떤 동아리예요?")).toBeInTheDocument();
  });

  it("calls onPickExample with the card's question text on click", async () => {
    const user = userEvent.setup();
    const onPickExample = vi.fn();
    render(<ChatEmptyState show onPickExample={onPickExample} />);
    await user.click(screen.getByText("다정은 어떤 동아리예요?"));
    expect(onPickExample).toHaveBeenCalledWith("다정은 어떤 동아리예요?");
  });

  it("renders nothing when show is false", () => {
    const { container } = render(<ChatEmptyState show={false} onPickExample={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ChatEmptyState for normal members (ADR-034)", () => {
  it("says answers come from general knowledge and drops the club-material examples", () => {
    render(<ChatEmptyState show member onPickExample={vi.fn()} />);
    expect(screen.getByText(/동아리 자료 없이 일반 지식으로 답/)).toBeInTheDocument();
    expect(screen.getByText("녹차는 몇 도 물에 우려요?")).toBeInTheDocument();
    expect(screen.queryByText("총무 인수인계 때 계좌·비품 뭘 넘겨야 해요?")).not.toBeInTheDocument();
    expect(screen.queryByText("다정은 어떤 동아리예요?")).not.toBeInTheDocument();
  });
});
