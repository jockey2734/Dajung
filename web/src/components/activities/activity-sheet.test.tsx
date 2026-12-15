import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { Activity, ActivityIn } from "@/types/activities";

import { ActivitySheet } from "./activity-sheet";

const ONE_DAY: Activity = {
  id: "a1",
  start_date: "2026-12-12",
  end_date: null,
  semester: "2026-2",
  kind: "티파티",
  title: "기말 티파티",
  place: null,
  attendees: null,
  note: null,
  tastes: ["흙향"],
  teas: [],
  created_at: "2026-12-12T10:00:00Z",
  updated_at: "2026-12-12T10:00:00Z",
};
const TRIP: Activity = { ...ONE_DAY, id: "a2", kind: "MT", title: "가을 MT", start_date: "2026-11-01", end_date: "2026-11-02" };

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [] }))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(activity: Activity | null, onSave = vi.fn<(body: ActivityIn) => Promise<void>>(async () => undefined)) {
  render(<ActivitySheet open activity={activity} onClose={vi.fn()} onSave={onSave} />);
  return { sheet: within(screen.getByRole("dialog")), onSave };
}

describe("ActivitySheet polish (운하 brief, 2026-12-16)", () => {
  it("folds 끝나는 날 behind 여러 날, and folding it back clears the date", async () => {
    const user = userEvent.setup();
    const { sheet, onSave } = open(ONE_DAY);
    expect(sheet.queryByText("끝나는 날")).toBeNull();
    const more = sheet.getByRole("button", { name: "여러 날" });
    expect(more).toHaveAttribute("aria-expanded", "false");

    await user.click(more);
    const end = sheet.getByLabelText("끝나는 날");
    // Focus moves to the new field instead of dropping to the page.
    // 초점은 페이지로 떨어지지 않고 새 칸으로 간다.
    expect(end).toHaveFocus();
    await user.type(end, "2026-12-13");

    await user.click(sheet.getByRole("button", { name: "하루만" }));
    expect(sheet.queryByText("끝나는 날")).toBeNull();
    expect(sheet.getByRole("button", { name: "여러 날" })).toHaveFocus();

    await user.click(sheet.getByRole("button", { name: "저장" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ end_date: null }));
  });

  it("opens 끝나는 날 at once when the record already spans days", () => {
    const { sheet } = open(TRIP);
    expect(sheet.getByLabelText("끝나는 날")).toHaveValue("2026-11-02");
    expect(sheet.queryByRole("button", { name: "여러 날" })).toBeNull();
  });

  it("picks 종류 with one tap on radio chips and saves it", async () => {
    const user = userEvent.setup();
    const { sheet, onSave } = open(ONE_DAY);
    expect(sheet.queryByRole("combobox", { name: "종류" })).toBeNull();
    const kinds = within(sheet.getByRole("radiogroup", { name: "종류" }));
    expect(kinds.getAllByRole("radio")).toHaveLength(12);
    expect(kinds.getByRole("radio", { name: "티파티" })).toBeChecked();

    await user.click(kinds.getByText("다회"));
    expect(kinds.getByRole("radio", { name: "다회" })).toBeChecked();
    await user.click(sheet.getByRole("button", { name: "저장" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: "다회" }));
  });

  it("parts the sheet with hairlines, marks picked notes softly, and pins the footer", () => {
    const { sheet } = open(ONE_DAY);
    const parts = document.querySelectorAll("[data-sheet-part]");
    expect(parts).toHaveLength(3);
    for (const part of parts) expect(part).toHaveClass("border-t", "border-hairline", "first:border-t-0");

    const picked = sheet.getByRole("button", { name: "흙향" });
    expect(picked).toHaveAttribute("aria-pressed", "true");
    expect(picked).toHaveClass("bg-primary/20", "text-primary-pressed", "border-primary");
    expect(picked.querySelector("svg")).not.toBeNull();
    expect(sheet.getByRole("button", { name: "꽃향" }).querySelector("svg")).toBeNull();

    const footer = document.querySelector("[data-sheet-footer]");
    expect(footer).toHaveClass("sticky", "bottom-0", "border-t");
    expect(within(footer as HTMLElement).getByRole("button", { name: "저장" })).toBeInTheDocument();
  });
});
