import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { YearCard } from "@/components/timeline/year-card";
import { TimelineViewContext } from "@/components/timeline/timeline-view";
import type { YearGroup } from "@/lib/timeline";

afterEach(cleanup);

const busy: YearGroup = {
  year: 2024,
  presidents: [],
  events: [1, 2, 3, 4, 5].map((n) => ({
    date: `2024-0${n}`,
    year: 2024,
    title: `사건 ${n}`,
    kind: "activity" as const,
    description: "",
  })),
};

const titles = () =>
  within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent?.replace(/^2024\.0\d/, ""));

// Busy years on the pinned track fold to their first 3 events behind a quiet toggle
// (운하 2026-12-15); phones keep the full list.
// 고정 트랙의 바쁜 해는 처음 3개만 보이고 조용한 토글 뒤로 접힌다 (운하 2026-12-15).
// 휴대폰은 전체 목록 그대로.
describe("YearCard folding (2026-12-15)", () => {
  it("shows 3 events, then all of them and back", async () => {
    const user = userEvent.setup();
    render(<YearCard group={busy} boxed />);
    expect(titles()).toEqual(["사건 1", "사건 2", "사건 3"]);
    const toggle = screen.getByRole("button", { name: "사건 2개 더 보기" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(titles()).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "접기" }));
    expect(screen.getByRole("button", { name: "사건 2개 더 보기" })).toBeInTheDocument();
  });

  it("does not fold on phones or for short years", () => {
    render(<YearCard group={busy} />);
    expect(titles()).toHaveLength(5);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    render(<YearCard group={{ ...busy, events: busy.events.slice(0, 3) }} boxed />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens itself when the graph jumps to a folded event", () => {
    render(
      <TimelineViewContext.Provider value={{ majorOnly: false, highlight: "2024-05-사건 5" }}>
        <YearCard group={busy} boxed />
      </TimelineViewContext.Provider>,
    );
    expect(titles()).toHaveLength(5);
    expect(screen.getByRole("button", { name: "접기" })).toHaveAttribute("aria-expanded", "true");
  });
});
