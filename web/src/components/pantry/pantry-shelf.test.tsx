import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PantryShelf, fillersNeeded, gramsLabel } from "./pantry-shelf";
import { tinColour } from "./pantry-vessels";
import type { PantryItemOut } from "@/types/pantry";

afterEach(cleanup);

function item(overrides: Partial<PantryItemOut>): PantryItemOut {
  return {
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
    ...overrides,
  };
}

// 찻장 보기 (운하 2026-12-15): tins on shelf rows with a kind lid, %, about-grams and
// packs; editors quick-edit 25–100% / 수량 / 메모 from the tin.
// 찻장 보기 (운하 2026-12-15): 선반 줄의 통, 종류 뚜껑, %·약 그램·봉지 수. 편집할 수
// 있으면 통에서 25–100%·수량·메모를 빠르게 고친다.
describe("PantryShelf (2026-12-15)", () => {
  it("shows each tin's fill, about-grams and packs, with a shelf ledge", () => {
    render(
      <PantryShelf
        items={[item({}), item({ id: "2", name: "대홍포", kind: "tea", remaining_pct: 25, quantity: 1, estimated_g: 25 })]}
        canEdit={false}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const coffee = screen.getByRole("article", { name: "원두" });
    expect(within(coffee).getByText("75%")).toBeInTheDocument();
    // The grams join the one readout line when the label is wide enough.
    // 라벨이 넉넉하면 그램이 잔량 한 줄에 붙는다.
    expect(coffee.querySelector("[data-readout-grams]")).toHaveTextContent("약 875g ·");
    expect(coffee.querySelector("[data-readout]")).toHaveTextContent("75%·약 875g · 2개");
    const tea = screen.getByRole("article", { name: "대홍포" });
    expect(tea).toHaveAttribute("data-tin", "tea");
    expect(within(tea).getByText("부족")).toBeInTheDocument();
    expect(document.querySelectorAll("li:not([data-shelf-filler]) > [data-shelf-ledge]")).toHaveLength(2);
  });

  // Tin labels (운하 2026-12-15): a kind icon instead of a text pill, the memo right
  // under the name, and the level bar in the lid's colour unless the pack runs low.
  // 통 라벨 (운하 2026-12-15): 글자 알약 대신 종류 아이콘, 이름 바로 아래 메모, 잔량
  // 막대는 곧 떨어질 때 말고는 뚜껑 색.
  it("labels each tin with a kind icon, a memo line and a level fill", () => {
    render(
      <PantryShelf
        items={[item({ note: "산미 있는 에티오피아" }), item({ id: "2", name: "대홍포", kind: "tea", remaining_pct: 25, quantity: 1, estimated_g: 25 })]}
        canEdit={false}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const coffee = screen.getByRole("article", { name: "원두" });
    // The kind is in the vessel's shape and, for screen readers, on the label.
    // 종류는 용기 모양에 있고, 화면 읽기용으로 라벨에도 있다.
    expect(within(coffee).getByText("커피")).toHaveClass("sr-only");
    // The memo is read out but not drawn on the shelf (운하 brief, 2026-12-16).
    // 메모는 읽어 주되 선반에는 그리지 않는다 (운하 브리프, 2026-12-16).
    expect(within(coffee).getByText("메모: 산미 있는 에티오피아")).toHaveClass("sr-only");
    // The tin fills from the bottom to its % in the lid's tint; amber when low
    // (운하 2026-12-15, was a progress bar).
    // 통이 % 높이만큼 아래부터 뚜껑 색으로 찬다. 부족하면 호박색 (운하 2026-12-15).
    const fill = (tin: HTMLElement) => within(tin).getByRole("img", { name: /남음/ });
    expect(fill(coffee).style.height).toBe("75%");
    expect(fill(coffee)).toHaveClass("bg-roast/80");
    expect(fill(screen.getByRole("article", { name: "대홍포" }))).toHaveClass("bg-[#D97706]/45");
    expect(document.querySelector("[data-cabinet]")).toContainElement(coffee);
  });

  it("gives view-only members no edit buttons and no empty slot", () => {
    render(<PantryShelf items={[item({})]} canEdit={false} onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("quick-edits the open pack, packs and memo from a tin", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(<PantryShelf items={[item({})]} canEdit onUpdate={onUpdate} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "원두 빠르게 수정" }));
    await user.click(screen.getByRole("button", { name: "50%" }));
    await user.click(screen.getByRole("button", { name: "수량 하나 늘리기" }));
    await user.type(screen.getByRole("textbox", { name: "메모" }), "새로 삼");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(onUpdate).toHaveBeenCalledWith("1", { remaining_pct: 50, quantity: 3, note: "새로 삼" });
  });

  it("finishes the open pack from the ⋯ menu, not the quick edit", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(<PantryShelf items={[item({})]} canEdit onUpdate={onUpdate} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "원두 메뉴" }));
    await user.click(await screen.findByRole("menuitem", { name: /다 마심/ }));
    expect(onUpdate).toHaveBeenCalledWith("1", { quantity: 1, remaining_pct: 100 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the add form from the empty shelf slot", async () => {
    const user = userEvent.setup();
    render(<PantryShelf items={[]} canEdit onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /새 차·커피 놓기/ }));
    expect(await screen.findByRole("heading", { name: "새 항목 추가" })).toBeInTheDocument();
  });

  it("writes grams as an estimate", () => {
    expect(gramsLabel(875)).toBe("약 875g");
    expect(gramsLabel(1500)).toBe("약 1.5kg");
    expect(gramsLabel(2000)).toBe("약 2kg");
    expect(gramsLabel(null)).toBeNull();
  });
});

// The standing cabinet keeps at least three shelves (운하 2026-12-15): empty cells fill
// the rows at each width, and the bottom row gets the teapot and the books.
// 서 있는 찻장은 선반을 적어도 세 칸 둔다 (운하 2026-12-15): 너비마다 빈 칸이 줄을 채우고,
// 맨 아래 줄에 자사호와 책이 놓인다.
describe("PantryShelf standing cabinet (2026-12-15)", () => {
  it("counts the fillers for three shelves at 2, 3 and 4 columns", () => {
    expect(fillersNeeded(3, 2)).toBe(3);
    expect(fillersNeeded(3, 3)).toBe(6);
    expect(fillersNeeded(3, 4)).toBe(9);
    expect(fillersNeeded(13, 4)).toBe(3);
  });

  it("shows each filler only at the widths that need it, with quiet props", () => {
    // 3 cells (2 tins + the slot).
    // 3칸 (통 2 + 빈 자리).
    render(<PantryShelf items={[item({}), item({ id: "2" })]} canEdit onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    const fillers = [...document.querySelectorAll("[data-shelf-filler]")];
    expect(fillers).toHaveLength(9);
    expect(fillers[0]).toHaveClass("flex", "sm:flex", "lg:flex");
    expect(fillers[3]).toHaveClass("hidden", "sm:flex", "lg:flex");
    expect(fillers[8]).toHaveClass("hidden", "sm:hidden", "lg:flex");
    const props = document.querySelectorAll("[data-shelf-prop]");
    expect(props.length).toBeGreaterThan(0);
    props.forEach((prop) => expect(prop.closest("[aria-hidden]")).not.toBeNull());
    expect(document.querySelector("[data-cabinet-crown]")).not.toBeNull();
    expect(document.querySelector("[data-cabinet-plinth]")).not.toBeNull();
  });

  it("stands each kind in its own vessel, tea tins coloured by name", () => {
    render(
      <PantryShelf
        items={[
          item({}),
          item({ id: "2", name: "대홍포", kind: "tea" }),
          item({ id: "3", name: "꿀", kind: "other", remaining_pct: 50 }),
        ]}
        canEdit={false}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole("article", { name: "원두" }).querySelector("[data-vessel]")).toHaveAttribute("data-vessel", "pouch");
    const tea = screen.getByRole("article", { name: "대홍포" });
    expect(tea.querySelector("[data-vessel]")).toHaveAttribute("data-vessel", "tin");
    expect(tea.querySelector("[data-tin-lid] span")).toHaveClass("bg-tin-crimson");
    expect(tinColour("대홍포")).toBe("crimson");
    const jar = screen.getByRole("article", { name: "꿀" });
    expect(jar.querySelector("[data-vessel]")).toHaveAttribute("data-vessel", "jar");
    expect(within(jar).getByRole("img", { name: "연 봉지 50% 남음" }).style.height).toBe("50%");
  });
});

// Scale and polish (운하 improve.md, 2026-12-15): props sized like real things, the
// readout stacks in a narrow label with no lone "·", and the add slot is quiet at rest.
// 크기와 다듬기 (운하 improve.md, 2026-12-15): 소품은 실물 크기로, 좁은 라벨에서는 잔량
// 표시가 "·" 없이 두 줄로, 빈 자리는 평소에 조용하게.
describe("PantryShelf scale and polish (2026-12-15)", () => {
  it("keeps every label one readout line, 부족 inline, grams only when wide", () => {
    render(
      <PantryShelf
        items={[item({}), item({ id: "2", name: "대홍포", kind: "tea", remaining_pct: 25, quantity: 1, estimated_g: 25 })]}
        canEdit={false}
        onUpdate={vi.fn()}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const label = document.querySelector("[data-tin-label]");
    expect(label).toHaveClass("@container");
    const readout = label?.querySelector("[data-readout]");
    expect(readout).toHaveClass("flex", "whitespace-nowrap");
    expect(readout).not.toHaveClass("flex-col");
    expect(label?.querySelector("[data-readout-grams]")).toHaveClass("hidden", "@[7rem]:inline");
    // 부족 sits in the readout line, right after the %, not on a line of its own.
    // 부족은 따로 한 줄이 아니라 잔량 줄 안, % 바로 뒤에 있다.
    const tea = screen.getByRole("article", { name: "대홍포" });
    const low = tea.querySelector("[data-low]");
    expect(low).toHaveTextContent("부족");
    // A narrow label shows only the amber dot; the word stays for screen readers.
    // 좁은 라벨은 호박색 점만, 낱말은 화면 읽기용으로 남는다.
    expect(low?.querySelector(".sr-only")).toHaveClass("@[6.5rem]:not-sr-only");
    expect(tea.querySelector("[data-readout-grams]")).toHaveClass("@[8.5rem]:inline");
    expect(low?.parentElement).toHaveAttribute("data-readout");
    expect(low?.previousElementSibling).toHaveTextContent("25%");
  });

  it("anchors the label low in each container, clear of the level window", () => {
    render(<PantryShelf items={[item({}), item({ id: "2", name: "대홍포", kind: "tea" })]} canEdit={false} onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    for (const label of document.querySelectorAll("[data-tin-label]")) {
      const slot = label.parentElement as HTMLElement;
      expect(slot.className).toMatch(/pr-\[1[23]%\]/);
      const body = slot.closest(".flex-col") as HTMLElement;
      expect(body).toHaveClass("justify-end");
      expect(body.className).not.toMatch(/justify-center/);
    }
  });


  it("keeps the add slot at half opacity until hover or focus", () => {
    render(<PantryShelf items={[]} canEdit onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByRole("button", { name: /새 차·커피 놓기/ })).toHaveClass(
      "opacity-50",
      "hover:opacity-100",
      "focus-visible:opacity-100",
    );
  });

  it("sizes the props to the cell, capped near real size", () => {
    render(<PantryShelf items={[]} canEdit={false} onUpdate={vi.fn()} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(document.querySelector('[data-shelf-prop="books"]')).toHaveClass("w-[min(10.25rem,80%)]");
    expect(document.querySelector('[data-shelf-prop="teapot"]')).toHaveClass("w-[min(12.5rem,94%)]");
  });
});
