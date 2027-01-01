import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/pantry" }));

const { BottomTabBar } = await import("@/components/shell/bottom-tab-bar");

afterEach(cleanup);

// Phones get the page buttons at the bottom instead of a top row wider than the
// screen (2026-12-09 mobile layout).
// 휴대폰은 화면보다 넓던 위쪽 줄 대신 아래에 페이지 버튼을 둔다 (2026-12-09 모바일 배치).
describe("BottomTabBar", () => {
  it("gives 집행부 the four pages and marks the current one", () => {
    render(<BottomTabBar role="staff" />);
    const nav = screen.getByRole("navigation", { name: "페이지" });
    expect(nav).toHaveClass("sm:hidden");
    for (const [label, href] of [["채팅", "/chat"], ["찻장", "/pantry"], ["자료", "/files"], ["정보", "/info"], ["활동", "/activities"], ["연혁", "/history"]]) {
      expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
    expect(screen.getByRole("link", { name: "찻장" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "채팅" })).not.toHaveAttribute("aria-current");
  });

  // 회의록 has its own api switch (ADR-048): off by default, never for members.
  // 회의록은 api에 자기 스위치가 있다 (ADR-048): 기본은 꺼짐, 일반 부원에게는 늘 없음.
  it("adds 회의록 after 자료 for 집행부 once it is switched on", () => {
    render(<BottomTabBar role="staff" minutes />);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/chat", "/pantry", "/files", "/minutes", "/info", "/activities", "/history"]);
    cleanup();
    render(<BottomTabBar role="staff" />);
    expect(screen.queryByRole("link", { name: "회의록" })).not.toBeInTheDocument();
    cleanup();
    render(<BottomTabBar role="member" minutes />);
    expect(screen.queryByRole("link", { name: "회의록" })).not.toBeInTheDocument();
  });

  it("gives normal members 채팅, 찻장, 활동 and 연혁 (ADR-034; 연혁 2026-12-12; 활동 2026-12-15)", () => {
    render(<BottomTabBar role="member" />);
    const links = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(links).toEqual(["/chat", "/pantry", "/activities", "/history"]);
  });
});
