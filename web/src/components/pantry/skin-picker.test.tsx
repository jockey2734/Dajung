import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { PantryItemOut } from "@/types/pantry";

import { PantryItemDialog } from "./pantry-item-dialog";
import { PantryShelf } from "./pantry-shelf";

afterEach(cleanup);

const ITEM: PantryItemOut = {
  id: "1",
  name: "원두",
  kind: "coffee",
  remaining_pct: 75,
  capacity_g: 500,
  quantity: 1,
  estimated_g: 375,
  note: null,
  skin: null,
  updated_by: { id: "u", name: "테스트" },
  created_at: "2026-12-15T00:00:00Z",
  updated_at: "2026-12-15T00:00:00Z",
};

describe("용기 스킨 (운하 brief, 2026-12-15)", () => {
  it("offers 자동 plus the drawn skins and saves the pick", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<PantryItemDialog open item={ITEM} onClose={vi.fn()} onSave={onSave} />);

    const group = within(screen.getByRole("group", { name: "용기 스킨" }));
    const radios = group.getAllByRole("radio");
    // 자동 + 6 drawn skins; the puer cake comes with its own artwork later.
    // 자동 + 그려진 스킨 6개. 보이차 병차는 그림과 함께 나중에 온다.
    expect(radios).toHaveLength(7);
    expect(group.getByRole("radio", { name: "자동 (종류대로)" })).toBeChecked();
    expect(group.queryByRole("radio", { name: "운남 보이차 병차" })).toBeNull();

    await user.click(group.getByRole("radio", { name: "블랙 파우치" }));
    expect(group.getByRole("radio", { name: "블랙 파우치" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ skin: "black_pouch" }));
  });

  it("goes back to the default look with 자동", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async () => {});
    render(<PantryItemDialog open item={{ ...ITEM, skin: "cork_jar" }} onClose={vi.fn()} onSave={onSave} />);
    expect(screen.getByRole("radio", { name: "코르크 유리병" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "자동 (종류대로)" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ skin: null }));
  });

  it("draws the picked skin on the shelf behind the same label", () => {
    render(
      <PantryShelf
        items={[
          { ...ITEM, id: "a", name: "원두", skin: "black_pouch" },
          { ...ITEM, id: "b", name: "백차", kind: "tea", skin: "silver_needle_white" },
          { ...ITEM, id: "c", name: "녹차", kind: "tea", skin: "longjing_jade" },
        ]}
        canEdit={false}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const pouch = screen.getByRole("article", { name: "원두" });
    expect(pouch).toHaveAttribute("data-skin", "black_pouch");
    expect(pouch.querySelector("[data-valve]")).not.toBeNull();
    expect(pouch.querySelector("[data-tin-label]")).not.toBeNull();
    const porcelain = screen.getByRole("article", { name: "백차" });
    expect(porcelain.querySelector(".porcelain-glaze")).not.toBeNull();
    expect(screen.getByRole("article", { name: "녹차" }).querySelector("[data-etching]")).not.toBeNull();
  });
});
