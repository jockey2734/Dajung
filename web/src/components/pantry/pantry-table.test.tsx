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
  estimated_g: 100,
  note: null,
  updated_by: { id: "u1", name: "운하" },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function renderTable(onUpdate = vi.fn().mockResolvedValue(undefined)) {
  render(
    <PantryTable
      items={[tea]}
      sort="updated_at"
      order="desc"
      onSortChange={vi.fn()}
      onUpdate={onUpdate}
      onDelete={vi.fn()}
      onAdd={vi.fn()}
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
