import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PantryToolbar } from "./pantry-toolbar";

afterEach(() => cleanup());

describe("PantryToolbar (2026-12-13)", () => {
  it("shows the counts, and the low count only when there is one", () => {
    const { rerender } = render(
      <PantryToolbar counts={{ total: 4, low: 1 }} kind="all" onKind={vi.fn()} query="" onQuery={vi.fn()} lowOnly={false} onLowOnly={vi.fn()} />,
    );
    expect(screen.getByText("전체 4개")).toBeInTheDocument();
    expect(screen.getByText("부족 1개")).toBeInTheDocument();
    rerender(<PantryToolbar counts={{ total: 4, low: 0 }} kind="all" onKind={vi.fn()} query="" onQuery={vi.fn()} lowOnly={false} onLowOnly={vi.fn()} />);
    expect(screen.queryByText(/부족/)).not.toBeInTheDocument();
  });

  it("picks a kind and types a search", async () => {
    const user = userEvent.setup();
    const onKind = vi.fn();
    const onQuery = vi.fn();
    render(<PantryToolbar counts={{ total: 1, low: 0 }} kind="all" onKind={onKind} query="" onQuery={onQuery} lowOnly={false} onLowOnly={vi.fn()} />);
    expect(screen.getByRole("button", { name: "전체" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "커피" }));
    expect(onKind).toHaveBeenCalledWith("coffee");
    await user.type(screen.getByPlaceholderText("차·커피 이름 검색..."), "녹");
    expect(onQuery).toHaveBeenCalledWith("녹");
  });
});

// 부족 N개 is a filter toggle (운하 2026-12-15).
// 부족 N개는 거르기 토글이다 (운하 2026-12-15).
describe("PantryToolbar low filter (2026-12-15)", () => {
  it("toggles low-only from the 부족 count", async () => {
    const user = userEvent.setup();
    const onLowOnly = vi.fn();
    render(
      <PantryToolbar counts={{ total: 4, low: 1 }} kind="all" onKind={vi.fn()} query="" onQuery={vi.fn()} lowOnly={false} onLowOnly={onLowOnly} />,
    );
    const low = screen.getByRole("button", { name: "부족 1개" });
    expect(low).toHaveAttribute("aria-pressed", "false");
    await user.click(low);
    expect(onLowOnly).toHaveBeenCalledWith(true);
  });
});
