import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PantryChanges } from "./pantry-changes";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, json: async () => body }) as Response);

// 찻장 변경 기록 in the edit window (운하 2026-12-18).
// 편집 창 안의 찻장 변경 기록 (운하 2026-12-18).
describe("PantryChanges", () => {
  it("stays folded until opened, then lists changes with time, name and what changed", async () => {
    const fetchMock = reply({
      changes: [
        {
          id: "c2",
          action: "update",
          changes: { remaining_pct: [75, 25] },
          changed_by: { id: "u1", name: "테스트" },
          changed_at: "2026-12-18T05:00:00Z",
        },
        {
          id: "c1",
          action: "create",
          changes: { remaining_pct: [null, 75], quantity: [null, 1] },
          changed_by: { id: "u1", name: "테스트" },
          changed_at: "2026-12-17T05:00:00Z",
        },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PantryChanges itemId="item-1" />);
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "변경 기록" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/pantry/item-1/changes");
    const rows = await screen.findAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("테스트");
    expect(rows[0]).toHaveTextContent("잔량 75% → 25%");
    expect(rows[1]).toHaveTextContent("새로 추가 · 잔량 75% · 수량 1");
    expect(screen.getByRole("button", { name: "변경 기록" })).toHaveAttribute("aria-expanded", "true");
  });

  it("says when there is no history yet", async () => {
    vi.stubGlobal("fetch", reply({ changes: [] }));
    render(<PantryChanges itemId="item-1" />);
    await userEvent.click(screen.getByRole("button", { name: "변경 기록" }));
    expect(await screen.findByText(/아직 기록이 없습니다/)).toBeInTheDocument();
  });

  it("shows an error it can be retried from", async () => {
    vi.stubGlobal("fetch", reply({}, false));
    render(<PantryChanges itemId="item-1" />);
    await userEvent.click(screen.getByRole("button", { name: "변경 기록" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("기록을 불러오지 못했습니다");
  });
});
