import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PantryItemOut } from "@/types/pantry";

const ITEM: PantryItemOut = {
  id: "1",
  name: "원두",
  kind: "coffee",
  remaining_pct: 75,
  capacity_g: 500,
  quantity: 2,
  estimated_g: 875,
  note: null,
  updated_by: { id: "u", name: "테스트" },
  created_at: "2026-12-15T00:00:00Z",
  updated_at: "2026-12-15T00:00:00Z",
};

vi.mock("@/lib/use-pantry", () => ({
  usePantry: () => ({
    items: [ITEM],
    alert: null,
    loading: false,
    error: null,
    sort: "updated_at",
    order: "desc",
    setSort: vi.fn(),
    setOrder: vi.fn(),
    updateItem: vi.fn(),
    addItem: vi.fn(),
    deleteItem: vi.fn(),
  }),
}));

const { PantryClient } = await import("./pantry-client");

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

// 찻장 보기 is the default and the 목록 보기 choice is remembered (운하 2026-12-15).
// 찻장 보기가 기본이고 목록 보기를 고르면 기억한다 (운하 2026-12-15).
describe("PantryClient view toggle (2026-12-15)", () => {
  it("opens on the shelf and remembers 목록 보기", async () => {
    const user = userEvent.setup();
    render(<PantryClient canEdit />);
    expect(screen.getByRole("list", { name: "찻장" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "찻장 보기" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "목록 보기" }));
    expect(screen.queryByRole("list", { name: "찻장" })).toBeNull();
    expect(window.localStorage.getItem("dajung.pantry.view")).toBe("list");
    cleanup();
    render(<PantryClient canEdit />);
    expect(screen.getByRole("button", { name: "목록 보기" })).toHaveAttribute("aria-pressed", "true");
  });
});
