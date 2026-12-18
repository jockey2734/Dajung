import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { NoteHistory } from "./note-history";
import type { NoteVersionOut, NoteVersionSummary } from "@/types/notes";

afterEach(() => {
  cleanup();
});

const summary = (id: string, hour: number, hidden = false): NoteVersionSummary => ({
  version_id: id,
  saved_at: `2026-12-18T0${hour}:00:00Z`,
  saved_by_name: "테스트",
  kind: "save",
  restored_from: null,
  hidden,
});

const NOTES: Record<string, NoteVersionOut> = {
  c: { ...summary("c", 3), semester: "2026-2", body: "# 노트\n새 줄" },
  b: { ...summary("b", 2, true), semester: "2026-2", body: "숨긴 판" },
  a: { ...summary("a", 1), semester: "2026-1", body: "# 노트\n옛 줄" },
};

function setup(list: NoteVersionSummary[]) {
  const getVersion = vi.fn(async (id: string) => NOTES[id]);
  render(
    <NoteHistory
      canRestore={false}
      canHide={false}
      canSeeHidden
      listVersions={async () => list}
      getVersion={getVersion}
      onRestore={vi.fn()}
      setHidden={vi.fn()}
    />,
  );
  return { getVersion, user: userEvent.setup() };
}

// 판 비교 on the 정리 노트 history (운하 brief, 2026-12-18).
// 정리 노트 기록의 판 비교 (운하 브리프, 2026-12-18).
describe("NoteHistory compare", () => {
  it("compares with the previous visible version, skipping deleted ones", async () => {
    const { getVersion, user } = setup([summary("c", 3), summary("b", 2, true), summary("a", 1)]);
    await user.click(screen.getByRole("button", { name: "기록" }));
    await user.click(screen.getAllByRole("button", { name: /판 보기$/ })[0]);
    expect(getVersion).toHaveBeenCalledWith("a");
    expect(getVersion).not.toHaveBeenCalledWith("b");
    expect(screen.getByRole("tab", { name: "바뀐 점" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector("[data-semester-change]")).toHaveTextContent("학기: 2026-1 → 2026-2");
    expect(document.querySelector('[data-diff="add"]')).toHaveTextContent("새 줄");
    expect(document.querySelector('[data-diff="del"]')).toHaveTextContent("옛 줄");
  });

  it("shows only the content for the oldest version", async () => {
    const { user } = setup([summary("a", 1)]);
    await user.click(screen.getByRole("button", { name: "기록" }));
    await user.click(screen.getByRole("button", { name: /판 보기$/ }));
    expect(screen.getByText("첫 판이라 비교할 앞 판이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });
});
