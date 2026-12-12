import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PantryToolbar } from "./pantry-toolbar";

afterEach(() => cleanup());

describe("PantryToolbar (2026-12-13)", () => {
  it("shows the counts, and the low count only when there is one", () => {
    const { rerender } = render(
      <PantryToolbar counts={{ total: 4, low: 1 }} kind="all" onKind={vi.fn()} query="" onQuery={vi.fn()} />,
    );
    expect(screen.getByText("전체 4개")).toBeInTheDocument();
    expect(screen.getByText("부족 1개")).toBeInTheDocument();
    rerender(<PantryToolbar counts={{ total: 4, low: 0 }} kind="all" onKind={vi.fn()} query="" onQuery={vi.fn()} />);
    expect(screen.queryByText(/부족/)).not.toBeInTheDocument();
  });

  it("picks a kind and types a search", async () => {
    const user = userEvent.setup();
    const onKind = vi.fn();
    const onQuery = vi.fn();
    render(<PantryToolbar counts={{ total: 1, low: 0 }} kind="all" onKind={onKind} query="" onQuery={onQuery} />);
    expect(screen.getByRole("button", { name: "전체" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "커피" }));
    expect(onKind).toHaveBeenCalledWith("coffee");
    await user.type(screen.getByPlaceholderText("차·커피 이름 검색..."), "녹");
    expect(onQuery).toHaveBeenCalledWith("녹");
  });
});
