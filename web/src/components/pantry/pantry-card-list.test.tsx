import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PantryCardList } from "./pantry-card-list";
import type { PantryItemOut } from "@/types/pantry";

afterEach(() => {
  cleanup();
});

const items: PantryItemOut[] = [
  {
    id: "1",
    name: "케냐 AA",
    kind: "coffee",
    remaining_pct: 75,
    capacity_g: 200,
    quantity: 1,
    estimated_g: 150,
    note: null,
    updated_by: { id: "u1", name: "운하" },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function renderList(order: "asc" | "desc", onSortChange = vi.fn()) {
  return render(
    <PantryCardList
      items={items}
      sort="updated_at"
      order={order}
      onSortChange={onSortChange}
      onUpdate={vi.fn()}
      onDelete={vi.fn()}
      onAdd={vi.fn()}
      canEdit
    />,
  );
}

describe("PantryCardList sort toggle (webapp-spec S17)", () => {
  it("calls onSortChange with the currently active sort field on click", async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    renderList("desc", onSortChange);

    await user.click(screen.getByRole("button", { name: /^내림차순/ }));
    expect(onSortChange).toHaveBeenCalledWith("updated_at");
  });

  it("shows a down arrow when order is desc and an up arrow when order is asc", () => {
    const { rerender } = renderList("desc");
    expect(screen.getByRole("button", { name: /^내림차순/ })).toBeInTheDocument();

    rerender(
      <PantryCardList
        items={items}
        sort="updated_at"
        order="asc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit
      />,
    );
    expect(screen.getByRole("button", { name: /^오름차순/ })).toBeInTheDocument();
  });
});

describe("PantryCardList weight for every kind", () => {
  const tea: PantryItemOut = {
    ...items[0],
    id: "t1",
    name: "예시녹차",
    kind: "tea",
    remaining_pct: 50,
    capacity_g: 200,
    quantity: 1,
    estimated_g: 100,
  };

  it("shows a tea card's estimate and lets its edit form change the weight", async () => {
    const user = userEvent.setup();
    render(
      <PantryCardList
        items={[tea]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit
      />,
    );
    expect(screen.getByText("100g")).toBeInTheDocument();

    await user.click(screen.getByText("예시녹차"));
    expect(await screen.findByDisplayValue("200")).toBeEnabled();
  });
});

describe("PantryCardList 수량", () => {
  const beans: PantryItemOut = {
    ...items[0],
    id: "b1",
    name: "예시원두",
    remaining_pct: 50,
    capacity_g: 200,
    quantity: 3,
    estimated_g: 500,
  };
  const bags: PantryItemOut = {
    ...items[0],
    id: "b2",
    name: "예시티백",
    kind: "tea",
    remaining_pct: 100,
    capacity_g: null,
    quantity: 20,
    estimated_g: null,
  };

  it("shows packs with the total, and a plain count for unweighed items", () => {
    render(
      <PantryCardList
        items={[beans, bags]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit
      />,
    );
    expect(screen.getByText("3개")).toBeInTheDocument();
    expect(screen.getByText("500g")).toBeInTheDocument();
    expect(screen.getByText("20개")).toBeInTheDocument();
  });

  it("edits 수량 in the card form", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <PantryCardList
        items={[beans]}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit
      />,
    );
    await user.click(screen.getByText("예시원두"));
    const quantity = await screen.findByLabelText("수량");
    expect(quantity).toHaveValue(3);
    await user.clear(quantity);
    await user.type(quantity, "2");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(onUpdate).toHaveBeenCalledWith("b1", expect.objectContaining({ quantity: 2 }));
  });
});

describe("PantryCardList view-only for members (ADR-034, 2026-12-10)", () => {
  it("hides 추가 and opens no editor when a card is tapped", async () => {
    const user = userEvent.setup();
    render(
      <PantryCardList
        items={items}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit={false}
      />,
    );
    expect(screen.queryByRole("button", { name: /추가/ })).not.toBeInTheDocument();
    await user.click(screen.getByText("케냐 AA"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("PantryCardList gauge (2026-12-13)", () => {
  it("changes what is left from the card without opening the form", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <PantryCardList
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
    await user.click(screen.getByRole("button", { name: "케냐 AA 남은 양 100%로" }));
    expect(onUpdate).toHaveBeenCalledWith("1", { remaining_pct: 100 });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the gauge as a picture only for view-only members", () => {
    render(
      <PantryCardList
        items={items}
        sort="updated_at"
        order="desc"
        onSortChange={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAdd={vi.fn()}
        canEdit={false}
      />,
    );
    expect(screen.getByRole("img", { name: "남은 양 75%" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /남은 양/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /메뉴/ })).not.toBeInTheDocument();
  });
});
