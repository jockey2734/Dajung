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
    // 자동 + all seven skins: a full 4 × 2 grid.
    // 자동 + 스킨 일곱 개: 4 × 2 격자가 꽉 찬다.
    expect(radios).toHaveLength(8);
    expect(group.getByRole("radio", { name: "자동 (종류대로)" })).toBeChecked();
    expect(group.getByRole("radio", { name: "운남 보이차 병차" })).not.toBeChecked();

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

  it("stands a puer cake on its stage for what is left, label hanging below", () => {
    const stages = ([100, 75, 50, 25, 0] as const).map((pct) => {
      cleanup();
      render(
        <PantryShelf
          items={[{ ...ITEM, name: "보이 숙차", kind: "tea", skin: "puerh_cake", remaining_pct: pct }]}
          canEdit={false}
          onUpdate={vi.fn()}
          onAdd={vi.fn()}
          onDelete={vi.fn()}
        />,
      );
      const cake = screen.getByRole("article", { name: "보이 숙차" });
      expect(cake.querySelector("[data-tin-label]")).not.toBeNull();
      expect(within(cake).getByRole("img", { name: new RegExp(`연 병차 ${pct}% 남음`) })).toBeInTheDocument();
      return cake.querySelector("[data-cake-stage]")?.getAttribute("data-cake-stage");
    });
    expect(stages).toEqual(["wrapped", "peeled", "cut", "chunks", "empty"]);
  });

  it("draws pressed-leaf fibres, never a tiled pattern, and a truly empty gap at 50%", () => {
    const at = (pct: 75 | 50 | 25 | 0) => {
      cleanup();
      render(
        <PantryShelf
          items={[{ ...ITEM, name: "보이 숙차", kind: "tea", skin: "puerh_cake", remaining_pct: pct }]}
          canEdit={false}
          onUpdate={vi.fn()}
          onAdd={vi.fn()}
          onDelete={vi.fn()}
        />,
      );
      return screen.getByRole("article", { name: "보이 숙차" });
    };
    let cake = at(50);
    expect(cake.querySelector("pattern")).toBeNull();
    expect(cake.querySelectorAll("[data-cake-leaf] path").length).toBeGreaterThan(40);
    // Nothing round is painted over the cut: the sheen follows the cut outline.
    // 잘린 곳 위에 둥근 것을 칠하지 않는다: 광은 잘린 윤곽을 따른다.
    expect(cake.querySelector("svg > circle")).toBeNull();
    expect(cake.querySelector("[data-cake-break]")).not.toBeNull();
    cake = at(75);
    expect(cake.querySelector("[data-cake-leaf]")).not.toBeNull();
    // 25%: chunks on a flat wrapper; 0%: the bare stand and a small wrapper, no pegs.
    // 25%: 납작한 포장지 위 조각, 0%: 빈 받침과 작은 포장지, 못 없음.
    cake = at(25);
    expect(cake.querySelector("[data-cake-wrapper]")).not.toBeNull();
    expect(cake.querySelector("[data-cake-leaf]")).not.toBeNull();
    cake = at(0);
    expect(cake.querySelector("[data-cake-wrapper]")).not.toBeNull();
    expect(cake.querySelector("[data-cake-leaf]")).toBeNull();
    expect(cake.querySelectorAll("rect.fill-oak-deep")).toHaveLength(0);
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
