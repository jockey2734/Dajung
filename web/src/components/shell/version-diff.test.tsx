import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DiffLines } from "./version-diff";
import { diffLines } from "@/lib/line-diff";

afterEach(() => {
  cleanup();
});

// Line view of a version compare (운하 brief, 2026-12-18).
// 판 비교의 줄 보기 (운하 브리프, 2026-12-18).
describe("DiffLines", () => {
  it("fills added and removed lines with the soft tokens and strikes removed text", () => {
    render(<DiffLines lines={diffLines("a\nold", "a\nnew")} />);
    const add = document.querySelector('[data-diff="add"]') as HTMLElement;
    const del = document.querySelector('[data-diff="del"]') as HTMLElement;
    expect(add).toHaveClass("bg-semantic-success-soft");
    expect(del).toHaveClass("bg-semantic-error-soft");
    expect(del.querySelector(".line-through")).not.toBeNull();
    expect(add.className).not.toMatch(/#[0-9a-f]{3,6}/i);
  });

  it("folds a long unchanged run behind a button that opens it", async () => {
    const before = ["1", "2", "3", "4", "5", "6"].join("\n");
    render(<DiffLines lines={diffLines(before, `${before}\n7`)} />);
    const fold = screen.getByRole("button", { name: "변하지 않은 5줄 보기" });
    expect(document.querySelectorAll("[data-diff]")).toHaveLength(2);
    await userEvent.click(fold);
    expect(document.querySelectorAll("[data-diff]")).toHaveLength(7);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
