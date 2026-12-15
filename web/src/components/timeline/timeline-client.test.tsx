import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TimelineClient } from "@/components/timeline/timeline-client";
import type { Timeline } from "@/types/timeline";

const timeline: Timeline = {
  founded: 2015,
  presidents: [
    { name: "회장 A", start: "2015-1", end: "2016-2" },
    { name: "회장 B", start: "2019-1", end: null },
  ],
  events: [
    { date: "2015", year: 2015, title: "창립", kind: "milestone", description: "첫 모임" },
    { date: "2020-10-28", year: 2020, title: "중앙동아리 승격", kind: "milestone", description: "" },
    { date: "2020-03", year: 2020, title: "개강 시음회", kind: "activity", description: "" },
  ],
};

const fetchMock = vi.fn();
const scrollIntoView = vi.fn();
const scrollTo = vi.fn();

// matchMedia answering the given queries as matching; others do not.
// 주어진 쿼리만 맞다고 답하는 matchMedia.
function media(matching: string[]) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: matching.includes(query),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  vi.stubGlobal("ResizeObserver", NoopObserver);
  vi.stubGlobal("scrollTo", scrollTo);
  Element.prototype.scrollIntoView = scrollIntoView;
  fetchMock.mockResolvedValue(Response.json(timeline));
  media([]);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  scrollIntoView.mockReset();
  scrollTo.mockReset();
});

const card = (year: number) => document.querySelector(`[data-year-card="${year}"]`);

describe("TimelineClient (연혁, 2026-12-12)", () => {
  it("shows the hero, the overview and one card per year on phones", async () => {
    render(<TimelineClient />);

    expect(await screen.findByText("2015 — PRESENT")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/timeline");
    expect(screen.getByRole("heading", { name: "한눈에 보기" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "명예의 전당" })).toHaveAttribute(
      "href",
      "/history/hall-of-fame",
    );
    // 활동 기록 sits beside it (2026-12-15).
    // 옆에 활동 기록 (2026-12-15).
    expect(screen.getByRole("link", { name: "활동 기록" })).toHaveAttribute("href", "/history/activities");
    expect(card(2015)).not.toBeNull();
    expect(card(2020)).not.toBeNull();
    const year2020 = within(card(2020) as HTMLElement);
    expect(year2020.getByText("중앙동아리 승격")).toBeInTheDocument();
    expect(year2020.getByText("2020.10.28")).toBeInTheDocument();
    expect(year2020.getByText("회장 · 회장 B")).toBeInTheDocument();
    expect(within(card(2015) as HTMLElement).getByText("회장 · 회장 A")).toBeInTheDocument();
  });

  // The year is a faint watermark peeking 26px above the card's top-right corner,
  // behind its text; the phone stack keeps every year on top (운하 improve.md, 2026-12-15).
  // 연도는 카드 오른쪽 위로 26px 나온 옅은 워터마크로 글 뒤에 있다. 휴대폰 목록은 모든
  // 해가 위 그대로 (운하 improve.md, 2026-12-15).
  it("puts each year as a watermark inside its card", async () => {
    render(<TimelineClient />);
    await screen.findByText("2015 — PRESENT");
    const mark = (card(2015) as HTMLElement).querySelector("[data-year-number]") as HTMLElement;
    expect(mark.parentElement).toHaveClass("overflow-visible", "rounded-2xl");
    expect(mark).toHaveClass("absolute", "-top-[26px]", "right-[18px]", "pointer-events-none", "select-none");
    const marks = Array.from(document.querySelectorAll("[data-year-number]"));
    expect(marks.map((node) => node.getAttribute("data-year-number"))).not.toContain("bottom");
  });

  it("previews a node on hover and jumps to its year card on click", async () => {
    const user = userEvent.setup();
    render(<TimelineClient />);

    const dot = await screen.findByRole("button", { name: "2020.10.28 · 중앙동아리 승격" });
    await user.hover(dot);
    expect(screen.getByRole("tooltip")).toHaveTextContent("2020.10.28 · 중앙동아리 승격");

    await user.click(dot);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    // A dot goes to its event inside the 2020 card and flashes it (2026-12-13).
    // 점은 2020 카드 안의 그 사건으로 가서 반짝인다 (2026-12-13).
    const item = scrollIntoView.mock.contexts[0] as HTMLElement;
    expect(card(2020)?.contains(item)).toBe(true);
    expect(item).toHaveAttribute("data-event-key", "2020-10-28-중앙동아리 승격");
    expect((item.firstElementChild as HTMLElement).className).toContain("bg-[#F6E7C1]");

    // A term starting in a year without a card jumps to the card before it.
    // 카드 없는 해에 시작한 임기는 그 앞 카드로 이동한다.
    await user.click(screen.getByRole("button", { name: /^회장 회장 B/ }));
    expect(scrollIntoView.mock.contexts[1]).toBe(card(2015));
  });

  it("labels each term bar with the full name on alternating leader lines", async () => {
    const user = userEvent.setup();
    render(<TimelineClient />);

    const first = await screen.findByRole("button", { name: /^회장 회장 A/ });
    const second = screen.getByRole("button", { name: /^회장 회장 B/ });
    // The name sits above the bar in full, not clipped inside it.
    // 이름은 막대 안에서 잘리지 않고 막대 위에 온전히 있다.
    expect(first).toHaveTextContent("회장 A");
    expect(second).toHaveTextContent("회장 B");
    expect([first.dataset.level, second.dataset.level]).toEqual(["0", "1"]);

    // The name is always visible, so the preview shows only the term.
    // 이름이 늘 보이므로 미리보기는 임기만 보인다.
    await user.hover(first);
    expect(screen.getByRole("tooltip")).toHaveTextContent("2015년 1학기 – 2016년 2학기");
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("회장 A");
  });

  it("pins a sideways track on wide screens and scrolls the window to jump", async () => {
    media(["(min-width: 768px)"]);
    const user = userEvent.setup();
    render(<TimelineClient />);

    await user.click(await screen.findByRole("button", { name: "2020.10.28 · 중앙동아리 승격" }));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.querySelector(".sticky.h-dvh")).not.toBeNull();
  });

  it("falls back to a still vertical list with reduced motion, even on wide screens", async () => {
    media(["(min-width: 768px)", "(prefers-reduced-motion: reduce)"]);
    render(<TimelineClient />);

    await screen.findByText("2015 — PRESENT");
    expect(document.querySelector(".sticky.h-dvh")).toBeNull();
    expect(card(2020)).not.toBeNull();
    expect((card(2020)?.parentElement as HTMLElement).style.opacity).toBe("");
  });

  it("says so when the file cannot be read", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    render(<TimelineClient />);
    expect(await screen.findByRole("alert")).toHaveTextContent("연혁을 불러오지 못했습니다.");
  });

  it("shows an empty state before the file exists", async () => {
    fetchMock.mockResolvedValue(Response.json({ founded: null, presidents: [], events: [] }));
    render(<TimelineClient />);
    expect(await screen.findByText("아직 연혁이 없습니다")).toBeInTheDocument();
  });

  it("shows only milestones with 주요 사건만 보기", async () => {
    const user = userEvent.setup();
    render(<TimelineClient />);
    const toggle = await screen.findByRole("switch", { name: "주요 사건만 보기" });
    const before = within(card(2020) as HTMLElement).getAllByRole("listitem").length;
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    const after = within(card(2020) as HTMLElement).queryAllByRole("listitem");
    expect(after.length).toBeLessThanOrEqual(before);
    expect(after.every((li) => within(li).queryByText("주요") !== null)).toBe(true);
  });

  it("steps years with the edge buttons and the arrow keys on wide screens", async () => {
    media(["(min-width: 768px)"]);
    const user = userEvent.setup();
    render(<TimelineClient />);
    // jsdom puts every card at 0, so the first year is the one being read.
    // jsdom에선 모든 카드가 0에 있어 첫 해를 읽는 중으로 본다.
    const nextButton = await screen.findByRole("button", { name: "다음 해 2020" });
    expect(screen.queryByRole("button", { name: /^이전 해/ })).toBeNull();
    await user.click(nextButton);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await user.keyboard("{ArrowRight}");
    expect(scrollTo).toHaveBeenCalledTimes(2);
    // Arrow keys at the first year going back do nothing.
    // 첫 해에서 ←는 아무 일도 하지 않는다.
    await user.keyboard("{ArrowLeft}");
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("keeps busy cards inside the screen on wide screens", async () => {
    media(["(min-width: 768px)"]);
    render(<TimelineClient />);
    await screen.findByRole("button", { name: "다음 해 2020" });
    const list = card(2020)?.querySelector("[data-event-list]");
    expect(list?.className).toContain("overflow-y-auto");
  });
});
