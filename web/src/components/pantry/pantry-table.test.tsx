import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PantryTable } from "./pantry-table";
import type { PantryItemOut } from "@/types/pantry";

afterEach(() => {
  cleanup();
});

const tea: PantryItemOut = {
  id: "t1",
  name: "예시녹차",
  kind: "tea",
  remaining_pct: 50,
  capacity_g: 200,
  quantity: 1,
  estimated_g: 100,
  note: null,
  updated_by: { id: "u1", name: "운하" },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function renderTable(onUpdate = vi.fn().mockResolvedValue(undefined), items: PantryItemOut[] = [tea]) {
  render(
    <PantryTable
      items={items}
      sort="updated_at"
      order="desc"
      onSortChange={vi.fn()}
      onUpdate={onUpdate}
      onDelete={vi.fn()}
      onAdd={vi.fn()}
      canEdit
    />,
  );
  return onUpdate;
}

describe("PantryTable weight for every kind", () => {
  it("lets a tea row edit its weight and shows the estimate", async () => {
    const user = userEvent.setup();
    const onUpdate = renderTable();

    const weight = screen.getByDisplayValue("200");
    expect(weight).toBeEnabled();
    expect(screen.getByText("100g")).toBeInTheDocument();

    await user.clear(weight);
    await user.type(weight, "300");
    await user.tab();
    expect(onUpdate).toHaveBeenCalledWith("t1", { capacity_g: 300 });
  });
});

// 운하, 2026-12-05: 수량 = packs or tins; 잔량% is the open one.
// 운하 2026-12-05: 수량 = 봉지·통 수. 잔량%는 연 한 개.
describe("PantryTable 수량", () => {
  it("edits a row's 수량", async () => {
    const user = userEvent.setup();
    const onUpdate = renderTable();
    const quantity = screen.getByLabelText("예시녹차 수량");
    expect(quantity).toHaveValue(1);
    await user.clear(quantity);
    await user.type(quantity, "3");
    await user.tab();
    expect(onUpdate).toHaveBeenCalledWith("t1", { quantity: 3 });
  });

  it("does not send an empty or negative 수량", async () => {
    const user = userEvent.setup();
    const onUpdate = renderTable();
    const quantity = screen.getByLabelText("예시녹차 수량");
    await user.clear(quantity);
    await user.tab();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(quantity).toHaveValue(1);
  });

  it("adds a new item with its 수량", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(
      <PantryTable
        items={[]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={onAdd}
        canEdit
      />,
    );
    await user.click(screen.getByText("+ 항목 추가"));
    await user.type(screen.getByPlaceholderText("이름"), "예시티백");
    const quantity = screen.getByLabelText("새 항목 수량");
    expect(quantity).toHaveValue(1);
    await user.clear(quantity);
    await user.type(quantity, "20");
    await user.click(screen.getByLabelText("새 항목 저장"));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: "예시티백", quantity: 20, capacity_g: null }));
  });
});

describe("PantryTable view-only for members (ADR-034, 2026-12-10)", () => {
  it("shows plain values with no inputs, add or delete", () => {
    render(
      <PantryTable
        items={[tea]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit={false}
      />,
    );
    expect(screen.getByText("예시녹차")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /항목 추가/ })).not.toBeInTheDocument();
  });
});

describe("PantryTable gauge, 부족 and 다 마심 (2026-12-13)", () => {
  it("sets what is left with one click on the gauge", async () => {
    const user = userEvent.setup();
    const onUpdate = renderTable();
    await user.click(screen.getByRole("button", { name: "예시녹차 남은 양 75%로" }));
    expect(onUpdate).toHaveBeenCalledWith("t1", { remaining_pct: 75 });
  });

  it("drops one step when the top filled step is clicked again", async () => {
    const user = userEvent.setup();
    const onUpdate = renderTable();
    // At 50% the second step is the top filled one.
    // 50%면 두 번째 칸이 맨 위 찬 칸.
    const [, second] = screen.getAllByRole("button", { name: "예시녹차 남은 양 25%로" });
    await user.click(second);
    expect(onUpdate).toHaveBeenCalledWith("t1", { remaining_pct: 25 });
  });

  it("tags the last pack at 25% or below as 부족, not one with packs behind it", () => {
    renderTable(vi.fn(), [
      { ...tea, id: "a", name: "마지막", remaining_pct: 25, quantity: 1 },
      { ...tea, id: "b", name: "넉넉", remaining_pct: 25, quantity: 3 },
    ]);
    expect(screen.getAllByText("부족")).toHaveLength(1);
  });

  it("다 마심 opens the next pack, from the row menu", async () => {
    const user = userEvent.setup();
    const onUpdate = renderTable(vi.fn().mockResolvedValue(undefined), [{ ...tea, quantity: 3 }]);
    await user.click(screen.getByRole("button", { name: "예시녹차 메뉴" }));
    await user.click(await screen.findByRole("menuitem", { name: /다 마심/ }));
    expect(onUpdate).toHaveBeenCalledWith("t1", { quantity: 2, remaining_pct: 100 });
  });

  it("shows the new count in the row after 다 마심 is saved", () => {
    const { rerender } = render(
      <PantryTable
        items={[{ ...tea, quantity: 3 }]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit
      />,
    );
    rerender(
      <PantryTable
        items={[{ ...tea, quantity: 2, remaining_pct: 100 }]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit
      />,
    );
    expect(screen.getByLabelText("예시녹차 수량")).toHaveValue(2);
  });
});
