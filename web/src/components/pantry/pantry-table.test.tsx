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
