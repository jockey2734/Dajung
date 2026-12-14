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

const LOW: PantryItemOut = { ...ITEM, id: "2", name: "대홍포", kind: "tea", remaining_pct: 25, quantity: 1, estimated_g: 25 };
const addItem = vi.fn();

vi.mock("@/lib/use-pantry", () => ({
  usePantry: () => ({
    items: [ITEM, LOW],
    alert: null,
    loading: false,
    error: null,
    sort: "updated_at",
    order: "desc",
    setSort: vi.fn(),
    setOrder: vi.fn(),
    updateItem: vi.fn(),
    addItem,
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

// The last 찻장 tidy-up (운하 2026-12-15): one 항목 추가 at the top right for every
// view, and 부족 N개 filters the shelf to the low items.
// 찻장 마무리 (운하 2026-12-15): 모든 보기에 오른쪽 위 항목 추가 하나, 부족 N개는
// 찻장을 부족한 것만 보이게 거른다.
describe("PantryClient header add and low filter (2026-12-15)", () => {
  it("adds from the header button through the shared form", async () => {
    const user = userEvent.setup();
    render(<PantryClient canEdit />);
    await user.click(screen.getByRole("button", { name: "항목 추가" }));
    expect(await screen.findByRole("heading", { name: "새 항목 추가" })).toBeInTheDocument();
    expect(screen.getByText("개당 용량(g)")).toBeInTheDocument();
  });

  it("hides the add button from view-only members", () => {
    render(<PantryClient canEdit={false} />);
    expect(screen.queryByRole("button", { name: "항목 추가" })).toBeNull();
  });

  it("shows only low items when 부족 is pressed", async () => {
    const user = userEvent.setup();
    render(<PantryClient canEdit={false} />);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "부족 1개" }));
    expect(screen.getAllByRole("article").map((tin) => tin.getAttribute("aria-label"))).toEqual(["대홍포"]);
  });
});
