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
// Dark mode (운하 brief, 2026-12-16): the glass card's edge is a token that dims in dark,
// not a fixed 60% white line.
// 다크 모드 (운하 브리프, 2026-12-16): 유리 카드 테두리는 어둠에서 옅어지는 토큰이다.
describe("YearCard dark tokens (2026-12-16)", () => {
  it("uses the glass-edge token for the card border", () => {
    const { container } = render(<YearCard group={busy} />);
    const glass = container.querySelector("article > div") as HTMLElement;
    expect(glass.className).toContain("border-glass-edge");
    expect(container.innerHTML).not.toMatch(/white\/60|bg-\[#|ring-\[#/);
  });
});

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

// The year watermark alternates top / bottom on the wide track, rests at 0.11 opacity
// and brightens to 0.22 with a 3px lift on card hover, motion only when allowed
// (운하 improve.md, 2026-12-15).
// 연도 워터마크는 넓은 트랙에서 위·아래로 번갈아 나오고, 0.11로 쉬다가 카드에 올리면
// 0.22로 밝아지며 3px 떠오른다. 움직임은 허용될 때만 (운하 improve.md, 2026-12-15).
describe("YearCard year watermark (2026-12-15)", () => {
  const mark = (container: HTMLElement) => container.querySelector("[data-year-number]") as HTMLElement;

  it("peeks above the top-right corner by default", () => {
    const { container } = render(<YearCard group={busy} boxed />);
    expect(mark(container)).toHaveAttribute("data-year-number", "top");
    expect(mark(container)).toHaveClass("-top-[26px]", "right-[18px]", "pointer-events-none");
    expect(mark(container)).not.toHaveClass("-bottom-[28px]");
    expect(mark(container).parentElement).not.toHaveClass("pb-16");
  });

  it("peeks below the bottom-right corner and makes room under the toggle", () => {
    const { container } = render(<YearCard group={busy} boxed peek="bottom" />);
    expect(mark(container)).toHaveAttribute("data-year-number", "bottom");
    expect(mark(container)).toHaveClass("-bottom-[28px]", "right-[18px]");
    expect(mark(container)).not.toHaveClass("-top-[26px]");
    expect(mark(container).parentElement).toHaveClass("pb-16", "overflow-visible", "group");
  });

  it("rests faint and brightens on hover, moving only without reduced motion", () => {
    const { container } = render(<YearCard group={busy} boxed />);
    expect(mark(container)).toHaveClass(
      "text-primary",
      "opacity-[0.11]",
      "group-hover:opacity-[0.22]",
      "motion-safe:group-hover:-translate-y-[3px]",
      "motion-safe:transition-[opacity,translate]",
    );
    expect(mark(container)).not.toHaveClass("group-hover:-translate-y-[3px]", "text-primary/10");
    expect(mark(container).parentElement).toHaveClass("motion-safe:hover:-translate-y-1");
    expect(mark(container).parentElement).not.toHaveClass("hover:-translate-y-1");
  });
});
